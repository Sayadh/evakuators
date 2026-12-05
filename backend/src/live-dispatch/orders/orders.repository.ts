/**
 * Order lifecycle writes. Every method:
 *
 * 1. locks the order row (`lockOrder`),
 * 2. asks the pure state machine whether the change is allowed (`planTransition`),
 * 3. writes the change, its audit event and its notifications (outbox) in the
 *    SAME transaction.
 *
 * Methods take a `tx` so the service layer can wrap them in an idempotent
 * transaction (`runIdempotent`) — the key, the change and the stored response
 * commit together.
 */
import { referrerShareFor } from '../../commission/commission-rule'
import { enqueue, enqueueRealtime } from '../notify/outbox'
import { raiseAlert, recordEvent, type ActorRef } from '../platform/audit'
import { DispatchError } from '../platform/errors'
import { Params, toDate, toNumber } from '../platform/params'
import { resolveSettings, type DispatchSettings } from '../platform/settings'
import type { Sql, SqlDatabase } from '../platform/sql'
import {
  assertAutoDispatchable,
  assertDispatchable,
  bumpOrder,
  createAttempt,
  notifyOrderChanged,
  revokePendingOffer,
} from '../dispatching/offers.repository'
import { CUSTOMER_CANCEL_REASONS, planTransition, type AttentionKind, type OrderAction, type OrderStatus } from './domain/order-state'
import { COLUMN_CASTS, updateColumns, type CreateOrderInput, type UpdateOrderInput } from './domain/order-input'
import { lockOrder, mapOrder, ORDER_COLUMNS, readOrder, snapshotOf, type OrderRow } from './order-row'
import { feePrice, feeRulesOf, freePriceAllowed, isFreePrice, orderFeeAmd } from '../wallet/domain/fees'
import { netFeeOf, post, refundOrderFee, settleOrderFee } from '../wallet/wallet-ledger'

const PROGRESS_COLUMN: Partial<Record<OrderAction, string>> = {
  EN_ROUTE: 'enRouteAt',
  ARRIVED: 'arrivedAt',
  START_TRANSPORT: 'transportStartedAt',
  COMPLETE: 'completedAt',
}

function checkVersion(order: OrderRow, expectedVersion: number | undefined): void {
  if (expectedVersion !== undefined && order.version !== expectedVersion) {
    throw new DispatchError('VERSION_CONFLICT', { currentVersion: order.version })
  }
}

async function endActiveAssignment(tx: Sql, order: OrderRow, reason: string, adminUserId: number | null): Promise<number | null> {
  if (order.activeAssignmentId === null) return null
  const rows = await tx.query<{ driverId: number }>(
    `UPDATE "OrderAssignment" SET "endedAt" = now(), "endReason" = $2, "endedByUserId" = $3::int
      WHERE "id" = $1::int AND "endedAt" IS NULL RETURNING "driverId"`,
    [order.activeAssignmentId, reason, adminUserId],
  )
  const driverId = rows[0] ? toNumber(rows[0].driverId) : null
  if (driverId !== null) {
    // The driver is free again: they re-enter the fair queue from now.
    await tx.query(
      `UPDATE "DriverPresence" SET "availableSince" = CASE WHEN "wantsOnline" AND NOT "externalBusy" THEN now() ELSE NULL END,
              "updatedAt" = now() WHERE "driverId" = $1::int`,
      [driverId],
    )
  }
  return driverId
}

async function resolveOpenRequest(tx: Sql, orderId: number, adminUserId: number | null, resolution: string): Promise<void> {
  await tx.query(
    `UPDATE "OrderDriverRequest" SET "status" = 'RESOLVED', "resolvedAt" = now(), "resolvedByUserId" = $2::int, "resolution" = $3
      WHERE "orderId" = $1::int AND "status" = 'OPEN'`,
    [orderId, adminUserId, resolution],
  )
}

async function pushToDriver(tx: Sql, order: OrderRow, driverId: number, kind: string): Promise<void> {
  const [{ version }] = await tx.query<{ version: number }>(`SELECT "version" FROM "DispatchOrder" WHERE "id" = $1::int`, [order.id])
  await enqueue(tx, {
    topic: 'push.order',
    payload: { orderId: order.id, driverId, kind },
    dedupeKey: `push-order:${order.id}:v${version}:${kind}`,
  })
}

/** One offer the driver let run out, with the order it was for */
export interface MissedOfferRow {
  order: OrderRow
  offerId: string
  offeredAt: Date
  expiresAt: Date
  /** null: the offer never reached his phone (delivery window) */
  deliveredAt: Date | null
  closeReason: string | null
  roadMeters: number | null
  etaSeconds: number | null
  straightLineMeters: number | null
  takenByOther: boolean
}

export class OrdersRepository {
  constructor(private readonly db: SqlDatabase) {}

  // ─── Create / edit ────────────────────────────────────────────────────────

  async create(tx: Sql, input: CreateOrderInput, adminUserId: number): Promise<OrderRow> {
    if (input.referrerDriverId) await assertReferrer(tx, input.referrerDriverId)
    const p = new Params()
    const rows = await tx.query<Record<string, unknown>>(
      `INSERT INTO "DispatchOrder" AS o ("source", "createdByUserId", "customerPhone", "customerName",
          "pickupLatitude", "pickupLongitude", "pickupAddress", "pickupPrecision",
          "destinationLatitude", "destinationLongitude", "destinationAddress",
          "vehicleMake", "vehicleModel", "vehiclePlate", "vehicleWeightKg", "problemDescription",
          "wheelsRoll", "steeringLocked", "gearboxLocked", "needsManipulator", "needsWheelSkates", "wheelSkatesCount",
          "pricingMode", "quotedPriceAmd", "internalNote", "referrerDriverId")
       VALUES ('ADMIN', ${p.add(adminUserId)}::int, ${p.add(input.customerPhone)}, ${p.add(input.customerName ?? null)},
          ${p.add(input.pickup.latitude)}::numeric, ${p.add(input.pickup.longitude)}::numeric, ${p.add(input.pickup.address)},
          ${p.add(input.pickup.latitude === null ? null : (input.pickup.precision ?? null))},
          ${p.add(input.destination?.latitude ?? null)}::numeric, ${p.add(input.destination?.longitude ?? null)}::numeric,
          ${p.add(input.destination?.address ?? null)},
          ${p.add(input.vehicle.make ?? null)}, ${p.add(input.vehicle.model ?? null)}, ${p.add(input.vehicle.plate ?? null)},
          ${p.add(input.vehicle.weightKg ?? null)}::int, ${p.add(input.problemDescription)},
          ${p.add(input.requirements.wheelsRoll ?? null)}::boolean, ${p.add(input.requirements.steeringLocked ?? null)}::boolean,
          ${p.add(input.requirements.gearboxLocked ?? null)}::boolean, ${p.add(input.requirements.needsManipulator ?? null)}::boolean,
          ${p.add(input.requirements.needsWheelSkates ?? null)}::boolean,
          ${p.add(input.requirements.needsWheelSkates === true ? (input.requirements.wheelSkatesCount ?? null) : null)}::smallint,
          ${p.add(input.pricing.mode)}::"OrderPricingMode", ${p.add(input.pricing.quotedPriceAmd ?? null)}::int,
          ${p.add(input.internalNote ?? null)}, ${p.add(input.referrerDriverId ?? null)}::int)
       RETURNING ${ORDER_COLUMNS}`,
      p.values,
    )
    const order = mapOrder(rows[0])
    await recordEvent(tx, order.id, 'ORDER_CREATED', { type: 'ADMIN', id: adminUserId }, {
      pricingMode: order.pricingMode,
      quotedPriceAmd: order.quotedPriceAmd,
    })
    await notifyOrderChanged(tx, order, 'ORDER_CREATED')
    return order
  }

  /**
   * Edits. A material change while SEARCHING revokes the pending offer (the
   * driver sees it disappear) and re-queues that driver so the NEW terms can
   * be offered — never silently accepted under the old ones. After
   * assignment, material changes are allowed only for price (audited) and
   * destination; pickup/requirements changes need a release + new search.
   */
  async update(tx: Sql, orderId: number, input: UpdateOrderInput, adminUserId: number): Promise<OrderRow> {
    const order = await lockOrder(tx, orderId)
    checkVersion(order, input.expectedVersion)
    if (order.status === 'COMPLETED' || order.status === 'CANCELLED') {
      const onlyNote = Object.keys(input).every((key) => key === 'expectedVersion' || key === 'internalNote')
      if (!onlyNote) throw new DispatchError('INVALID_TRANSITION', { action: 'EDIT', status: order.status })
    }
    const { columns, material } = updateColumns(input)
    if (input.referrerDriverId) await assertReferrer(tx, input.referrerDriverId)
    const assigned = order.activeAssignmentId !== null
    if (assigned) {
      const forbidden = material.filter((c) => !['quotedPriceAmd', 'pricingMode', 'destinationLatitude', 'destinationLongitude', 'destinationAddress'].includes(c))
      if (forbidden.length > 0) throw new DispatchError('INVALID_TRANSITION', { action: 'EDIT_ASSIGNED', fields: forbidden })
      if (columns.pricingMode !== undefined && columns.pricingMode !== order.pricingMode) {
        throw new DispatchError('INVALID_TRANSITION', { action: 'EDIT_ASSIGNED', fields: ['pricingMode'] })
      }
    }
    if (Object.keys(columns).length === 0) return order

    const changedMaterial = material.filter((column) => {
      const before = (order as unknown as Record<string, unknown>)[column]
      return String(before ?? '') !== String(columns[column] ?? '')
    })

    const p = new Params()
    const sets = Object.entries(columns).map(([column, value]) => `"${column}" = ${p.add(value as never)}::${COLUMN_CASTS[column]}`)
    if (changedMaterial.length > 0) sets.push('"termsVersion" = "termsVersion" + 1')
    if (changedMaterial.some((c) => c.startsWith('destination') || c.startsWith('pickup'))) {
      // Road figures describe the old points; never show them for the new ones.
      sets.push('"routeMeters" = NULL', '"routeSeconds" = NULL', '"routeComputedAt" = NULL', '"routeProvider" = NULL', '"routeManual" = false')
    }
    await bumpOrder(tx, orderId, sets, p)

    const admin: ActorRef = { type: 'ADMIN', id: adminUserId }
    await recordEvent(tx, orderId, 'ORDER_EDITED', admin, {
      fields: Object.keys(columns),
      material: changedMaterial,
      before: Object.fromEntries(Object.keys(columns).map((c) => [c, (order as unknown as Record<string, unknown>)[c] ?? null])),
      after: columns,
    })
    if (changedMaterial.some((c) => c === 'quotedPriceAmd' || c === 'pricingMode')) {
      await recordEvent(tx, orderId, 'PRICE_CHANGED', admin, {
        before: { mode: order.pricingMode, quotedPriceAmd: order.quotedPriceAmd },
        after: { mode: columns.pricingMode ?? order.pricingMode, quotedPriceAmd: columns.quotedPriceAmd ?? order.quotedPriceAmd },
      })
    }

    if (changedMaterial.length > 0 && order.status === 'SEARCHING') {
      const revoked = await revokePendingOffer(tx, orderId, 'TERMS_CHANGED', admin)
      if (revoked) {
        // Give the same driver a chance at the new terms.
        await tx.query(
          `UPDATE "DispatchCandidate" SET "status" = 'QUEUED' WHERE "attemptId" = $1::int AND "driverId" = $2::int`,
          [revoked.attemptId, revoked.driverId],
        )
        await tx.query(`UPDATE "DispatchAttempt" SET "offersMade" = GREATEST(0, "offersMade" - 1) WHERE "id" = $1::int`, [revoked.attemptId])
        await enqueue(tx, {
          topic: 'dispatch.advance',
          payload: { orderId, attemptId: revoked.attemptId },
          dedupeKey: `advance:${revoked.attemptId}:terms:${order.termsVersion + 1}`,
        })
      }
    }
    const updated = await lockOrder(tx, orderId)
    if (assigned && changedMaterial.length > 0 && updated.assignedDriverId) {
      await pushToDriver(tx, updated, updated.assignedDriverId, 'TERMS_CHANGED')
    }
    await notifyOrderChanged(tx, updated, 'ORDER_EDITED')
    return updated
  }

  async overrideRequirements(tx: Sql, orderId: number, note: string, expectedVersion: number, adminUserId: number): Promise<OrderRow> {
    if (note.trim().length < 5) throw new DispatchError('VALIDATION_FAILED', { field: 'note' })
    const order = await lockOrder(tx, orderId)
    checkVersion(order, expectedVersion)
    if (order.status !== 'DRAFT' && order.status !== 'NEEDS_ATTENTION') {
      throw new DispatchError('INVALID_TRANSITION', { action: 'OVERRIDE_REQUIREMENTS', status: order.status })
    }
    const p = new Params()
    await bumpOrder(
      tx,
      orderId,
      [`"requirementsOverrideAt" = now()`, `"requirementsOverrideBy" = ${p.add(adminUserId)}::int`, `"requirementsOverrideNote" = ${p.add(note.trim())}`, `"termsVersion" = "termsVersion" + 1`],
      p,
    )
    await recordEvent(tx, orderId, 'REQUIREMENTS_OVERRIDDEN', { type: 'ADMIN', id: adminUserId }, {
      note: note.trim(),
      unknownAtOverride: {
        vehicleWeightKg: order.vehicleWeightKg === null,
        wheelsRoll: order.wheelsRoll === null,
        steeringLocked: order.steeringLocked === null,
        gearboxLocked: order.gearboxLocked === null,
        needsManipulator: order.needsManipulator === null,
      },
    })
    return lockOrder(tx, orderId)
  }

  // ─── Dispatch control ─────────────────────────────────────────────────────

  async startDispatch(tx: Sql, orderId: number, expectedVersion: number, adminUserId: number, settings: DispatchSettings): Promise<OrderRow> {
    const order = await lockOrder(tx, orderId)
    checkVersion(order, expectedVersion)
    planTransition('START_DISPATCH', snapshotOf(order), 'ADMIN')
    assertDispatchable(order)
    assertAutoDispatchable(order)
    const attemptId = await createAttempt(tx, orderId, 'AUTO', adminUserId, settings)
    const p = new Params()
    await bumpOrder(
      tx,
      orderId,
      [`"status" = 'SEARCHING'`, `"attentionKind" = NULL`, `"statusBeforeAttention" = NULL`, `"dispatchStartedAt" = COALESCE("dispatchStartedAt", now())`],
      p,
    )
    await recordEvent(tx, orderId, 'DISPATCH_STARTED', { type: 'ADMIN', id: adminUserId }, { attemptId })
    await enqueue(tx, { topic: 'dispatch.advance', payload: { orderId, attemptId }, dedupeKey: `advance:${attemptId}:start` })
    const updated = await lockOrder(tx, orderId)
    await notifyOrderChanged(tx, updated, 'DISPATCH_STARTED')
    return updated
  }

  async stopDispatch(tx: Sql, orderId: number, expectedVersion: number, adminUserId: number): Promise<OrderRow> {
    const order = await lockOrder(tx, orderId)
    checkVersion(order, expectedVersion)
    const planned = planTransition('STOP_DISPATCH', snapshotOf(order), 'ADMIN')
    const admin: ActorRef = { type: 'ADMIN', id: adminUserId }
    await revokePendingOffer(tx, orderId, 'DISPATCH_STOPPED', admin)
    await tx.query(`UPDATE "DispatchAttempt" SET "endedAt" = now(), "endReason" = 'STOPPED' WHERE "orderId" = $1::int AND "endedAt" IS NULL`, [orderId])
    const p = new Params()
    await bumpOrder(tx, orderId, [`"status" = ${p.add(planned.to)}::"DispatchOrderStatus"`], p)
    await recordEvent(tx, orderId, 'DISPATCH_STOPPED', admin)
    const updated = await lockOrder(tx, orderId)
    await notifyOrderChanged(tx, updated, 'DISPATCH_STOPPED')
    return updated
  }

  // ─── Progress (driver, or an operator on the driver's behalf) ─────────────

  async progress(
    tx: Sql,
    orderId: number,
    action: 'EN_ROUTE' | 'ARRIVED' | 'START_TRANSPORT' | 'COMPLETE',
    actor: ActorRef,
    expectedVersion?: number,
  ): Promise<OrderRow> {
    const order = await lockOrder(tx, orderId)
    if (actor.type === 'DRIVER' && order.assignedDriverId !== actor.id) {
      // Not this driver's order: indistinguishable from "does not exist".
      throw new DispatchError('ORDER_NOT_FOUND')
    }
    checkVersion(order, expectedVersion)
    const planned = planTransition(action, snapshotOf(order), actor.type)
    const p = new Params()
    const sets = [`"status" = ${p.add(planned.to)}::"DispatchOrderStatus"`, `"${PROGRESS_COLUMN[action]}" = now()`]
    if (action === 'COMPLETE') sets.push('"activeAssignmentId" = NULL')
    const driverId = order.assignedDriverId
    if (action === 'COMPLETE') {
      // Driver wallet: the fee is settled to the order's final price (no-op if unbilled)
      if (order.activeAssignmentId !== null) {
        // A minimum price still waiting for the operator's call is not returned by completing
        const reviewing = await pendingPriceReview(tx, orderId)
        await settleOrderFee(tx, order.activeAssignmentId, feePrice(order), `COMPLETED: ${feePrice(order) ?? '—'}`, { allowDecrease: reviewing === null })
      }
      await endActiveAssignment(tx, order, 'COMPLETED', actor.type === 'ADMIN' ? actor.id : null)
    }
    await bumpOrder(tx, orderId, sets, p)
    await recordEvent(tx, orderId, `PROGRESS_${action}`, actor, { from: order.status, to: planned.to })
    // Referred order (2026-11-17): the referrer's share — after the fee above is settled
    if (action === 'COMPLETE' && order.referrerDriverId !== null && order.activeAssignmentId !== null) {
      await creditReferrer(tx, orderId, order.activeAssignmentId)
    }
    const updated = await lockOrder(tx, orderId)
    await notifyOrderChanged(tx, updated, `PROGRESS_${action}`, driverId ? [driverId] : [])
    if (actor.type === 'ADMIN' && driverId) await pushToDriver(tx, updated, driverId, `PROGRESS_${action}`)
    return updated
  }

  // ─── Price & payment ──────────────────────────────────────────────────────

  /**
   * Records the agreed price. An operator (actor ADMIN) or — since 2026-11 —
   * the assigned driver himself, who agrees it with the customer by phone.
   * `priceConfirmedBy` stays an admin user id (null when the driver set it);
   * who did it is always in the audit event's actor.
   */
  async confirmPrice(
    tx: Sql,
    orderId: number,
    agreedPriceAmd: number,
    expectedVersion: number | undefined,
    actor: ActorRef,
    settings?: DispatchSettings,
  ): Promise<OrderRow> {
    if (!Number.isSafeInteger(agreedPriceAmd) || agreedPriceAmd < 0 || agreedPriceAmd > 10_000_000) {
      throw new DispatchError('VALIDATION_FAILED', { field: 'agreedPriceAmd' })
    }
    const order = await lockOrder(tx, orderId)
    if (actor.type === 'DRIVER' && order.assignedDriverId !== actor.id) throw new DispatchError('ORDER_NOT_FOUND')
    checkVersion(order, expectedVersion)
    const planned = planTransition('CONFIRM_PRICE', snapshotOf(order), actor.type)
    // The minimum (free) price entered by the DRIVER (2026-11-12): refused for
    // a long trip outright; otherwise accepted, but an operator calls the
    // customer before the provisional fee goes back (OrderPriceReview).
    const driverFreePrice = actor.type === 'DRIVER' && !!settings && isFreePrice(agreedPriceAmd, settings)
    if (driverFreePrice && !freePriceAllowed(order.routeMeters, settings!)) {
      throw new DispatchError('PRICE_TOO_LOW_FOR_DISTANCE', { routeMeters: order.routeMeters, maxRouteMeters: settings!.walletFreeMaxRouteMeters })
    }
    const p = new Params()
    await bumpOrder(
      tx,
      orderId,
      [
        `"status" = ${p.add(planned.to)}::"DispatchOrderStatus"`,
        `"agreedPriceAmd" = ${p.add(agreedPriceAmd)}::int`,
        `"priceConfirmedAt" = now()`,
        `"priceConfirmedBy" = ${p.add(actor.type === 'ADMIN' ? actor.id : null)}::int`,
      ],
      p,
    )
    // Driver wallet: the provisional fee charged at accept becomes the fee for
    // this price — except a return for the minimum price, which waits for the review.
    const feeChangeAmd =
      order.activeAssignmentId !== null
        ? await settleOrderFee(tx, order.activeAssignmentId, agreedPriceAmd, `PRICE_AGREED: ${agreedPriceAmd}`, { allowDecrease: !driverFreePrice })
        : 0
    let priceReviewId: number | null = null
    if (driverFreePrice && order.activeAssignmentId !== null && actor.id !== null) {
      priceReviewId = await openPriceReview(tx, { orderId, assignmentId: order.activeAssignmentId, driverId: actor.id, priceAmd: agreedPriceAmd })
    }
    await recordEvent(tx, orderId, 'PRICE_CONFIRMED', actor, {
      agreedPriceAmd,
      quotedPriceAmd: order.quotedPriceAmd,
      ...(feeChangeAmd ? { feeChangeAmd } : {}),
      ...(priceReviewId ? { priceReviewId } : {}),
    })
    const updated = await lockOrder(tx, orderId)
    const driverId = updated.assignedDriverId
    if (actor.type === 'ADMIN' && driverId) await pushToDriver(tx, updated, driverId, 'PRICE_CONFIRMED')
    await notifyOrderChanged(tx, updated, 'PRICE_CONFIRMED')
    return updated
  }

  /**
   * Operator, after calling the customer about a minimum price the driver
   * entered (2026-11-12): APPROVE → the price stands and the provisional fee
   * goes back; CORRECT → the real price replaces it and the fee follows it.
   * Allowed in any status, even after completion — the call may come later.
   */
  async resolvePriceReview(
    tx: Sql,
    reviewId: number,
    input: { decision: 'APPROVE' | 'CORRECT'; correctedPriceAmd?: number | null; note?: string | null },
    adminUserId: number,
  ): Promise<OrderRow> {
    const [review] = await tx.query<{ id: number; orderId: number; assignmentId: number; driverId: number; priceAmd: number }>(
      `SELECT "id", "orderId", "assignmentId", "driverId", "priceAmd" FROM "OrderPriceReview" WHERE "id" = $1::int AND "status" = 'PENDING' FOR UPDATE`,
      [reviewId],
    )
    if (!review) throw new DispatchError('PRICE_REVIEW_NOT_FOUND')
    const orderId = toNumber(review.orderId)
    await lockOrder(tx, orderId)
    const admin: ActorRef = { type: 'ADMIN', id: adminUserId }
    const assignmentId = toNumber(review.assignmentId)
    const driverId = toNumber(review.driverId)
    if (input.decision === 'APPROVE') {
      await settleOrderFee(tx, assignmentId, toNumber(review.priceAmd), `PRICE_REVIEW_APPROVED: ${review.priceAmd}`)
      await tx.query(
        `UPDATE "OrderPriceReview" SET "status" = 'APPROVED', "resolvedAt" = now(), "resolvedByUserId" = $2::int, "note" = $3 WHERE "id" = $1::int`,
        [reviewId, adminUserId, input.note ?? null],
      )
      await bumpOrder(tx, orderId, [], new Params())
      await recordEvent(tx, orderId, 'PRICE_REVIEW_APPROVED', admin, { reviewId, priceAmd: review.priceAmd })
    } else {
      const corrected = input.correctedPriceAmd
      if (typeof corrected !== 'number' || !Number.isSafeInteger(corrected) || corrected <= 0 || corrected > 10_000_000) {
        throw new DispatchError('VALIDATION_FAILED', { field: 'correctedPriceAmd' })
      }
      const p = new Params()
      await bumpOrder(tx, orderId, [`"agreedPriceAmd" = ${p.add(corrected)}::int`, `"priceConfirmedAt" = now()`, `"priceConfirmedBy" = ${p.add(adminUserId)}::int`], p)
      await settleOrderFee(tx, assignmentId, corrected, `PRICE_CORRECTED: ${review.priceAmd} → ${corrected}`)
      await tx.query(
        `UPDATE "OrderPriceReview" SET "status" = 'CORRECTED', "correctedPriceAmd" = $2::int, "resolvedAt" = now(), "resolvedByUserId" = $3::int, "note" = $4 WHERE "id" = $1::int`,
        [reviewId, corrected, adminUserId, input.note ?? null],
      )
      await recordEvent(tx, orderId, 'PRICE_CORRECTED', admin, { reviewId, fromAmd: review.priceAmd, toAmd: corrected })
      await pushToDriver(tx, await lockOrder(tx, orderId), driverId, 'PRICE_CORRECTED')
    }
    await tx.query(
      `UPDATE "OrderAlert" SET "acknowledgedAt" = now(), "acknowledgedBy" = $2::int WHERE "dedupeKey" = $1 AND "acknowledgedAt" IS NULL`,
      [`price-review:${reviewId}`, adminUserId],
    )
    // A referred order completed while its price was under review waited for this (2026-11-17)
    await creditReferrer(tx, orderId, assignmentId)
    const updated = await lockOrder(tx, orderId)
    await notifyOrderChanged(tx, updated, 'PRICE_REVIEW_RESOLVED', [driverId])
    return updated
  }

  /** Operator: minimum prices waiting for a call, oldest first */
  async pendingPriceReviews(limit = 100) {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT r."id", r."orderId", o."number", r."driverId", t."driverName", t."phone" AS "driverPhone",
              o."customerPhone", o."customerName", o."pickupAddress", o."destinationAddress", o."routeMeters",
              r."priceAmd", r."createdAt"
         FROM "OrderPriceReview" r
         JOIN "DispatchOrder" o ON o."id" = r."orderId"
         JOIN "FleetDriverProfile" t ON t."id" = r."driverId"
        WHERE r."status" = 'PENDING'
        ORDER BY r."createdAt"
        LIMIT $1::int`,
      [Math.min(Math.max(limit, 1), 200)],
    )
    return rows.map((r) => ({
      id: toNumber(r.id),
      orderId: toNumber(r.orderId),
      orderNumber: String(r.number),
      driver: { id: toNumber(r.driverId), name: r.driverName === null ? null : String(r.driverName), phone: r.driverPhone === null ? null : String(r.driverPhone) },
      customer: { phone: String(r.customerPhone), name: r.customerName === null ? null : String(r.customerName) },
      pickupAddress: String(r.pickupAddress),
      destinationAddress: r.destinationAddress === null ? null : String(r.destinationAddress),
      routeMeters: r.routeMeters === null ? null : toNumber(r.routeMeters),
      priceAmd: toNumber(r.priceAmd),
      createdAt: toDate(r.createdAt).toISOString(),
    }))
  }

  /** Payment is its own fact. Completing an order never sets it. */
  async setPaymentStatus(tx: Sql, orderId: number, status: 'UNKNOWN' | 'UNPAID' | 'PAID', expectedVersion: number, adminUserId: number): Promise<OrderRow> {
    const order = await lockOrder(tx, orderId)
    checkVersion(order, expectedVersion)
    if (order.status === 'DRAFT' && status === 'PAID') throw new DispatchError('INVALID_TRANSITION', { action: 'SET_PAYMENT', status: order.status })
    const p = new Params()
    await bumpOrder(
      tx,
      orderId,
      [`"paymentStatus" = ${p.add(status)}::"OrderPaymentStatus"`, `"paymentUpdatedAt" = now()`, `"paymentUpdatedBy" = ${p.add(adminUserId)}::int`],
      p,
    )
    await recordEvent(tx, orderId, 'PAYMENT_STATUS_SET', { type: 'ADMIN', id: adminUserId }, { from: order.paymentStatus, to: status })
    const updated = await lockOrder(tx, orderId)
    await notifyOrderChanged(tx, updated, 'PAYMENT_STATUS_SET')
    return updated
  }

  // ─── Cancellation, problems, attention ────────────────────────────────────

  async cancel(
    tx: Sql,
    orderId: number,
    input: { reason: string; comment?: string | null; expectedVersion: number; refundDriverFee?: boolean },
    adminUserId: number,
  ): Promise<OrderRow> {
    const order = await lockOrder(tx, orderId)
    checkVersion(order, input.expectedVersion)
    planTransition('CANCEL', snapshotOf(order), 'ADMIN')
    const admin: ActorRef = { type: 'ADMIN', id: adminUserId }
    await revokePendingOffer(tx, orderId, 'ORDER_CANCELLED', admin)
    await tx.query(`UPDATE "DispatchAttempt" SET "endedAt" = now(), "endReason" = 'CANCELLED' WHERE "orderId" = $1::int AND "endedAt" IS NULL`, [orderId])
    // Driver wallet (2026-11-12): cancelled before he reached the pickup → his
    // fee comes back. After arrival only when the operator says so — he called
    // the customer and confirmed the driver came for nothing.
    if (order.activeAssignmentId !== null && (order.arrivedAt === null || input.refundDriverFee === true)) {
      await refundOrderFee(tx, order.activeAssignmentId, `ORDER_CANCELLED: ${input.reason}${order.arrivedAt ? ' (after arrival, by operator)' : ''}`)
    }
    const driverId = await endActiveAssignment(tx, order, 'ORDER_CANCELLED', adminUserId)
    await resolveOpenRequest(tx, orderId, adminUserId, 'ORDER_CANCELLED')
    const p = new Params()
    await bumpOrder(
      tx,
      orderId,
      [
        `"status" = 'CANCELLED'`,
        `"attentionKind" = NULL`,
        `"statusBeforeAttention" = NULL`,
        `"activeAssignmentId" = NULL`,
        `"cancelReason" = ${p.add(input.reason)}::"OrderCancelReason"`,
        `"cancelComment" = ${p.add(input.comment ?? null)}`,
        `"cancelledAt" = now()`,
      ],
      p,
    )
    await recordEvent(tx, orderId, 'ORDER_CANCELLED', admin, { reason: input.reason, comment: input.comment ?? null, releasedDriverId: driverId })
    const updated = await lockOrder(tx, orderId)
    if (driverId) await pushToDriver(tx, updated, driverId, 'ORDER_CANCELLED')
    await notifyOrderChanged(tx, updated, 'ORDER_CANCELLED', driverId ? [driverId] : [])
    return updated
  }

  /**
   * The driver asks out (CANCEL, only before setting off) or reports a PROBLEM.
   *
   * CANCEL (product decision, 2026-11):
   * - a CUSTOMER reason (CUSTOMER_WILL_CALL, CUSTOMER_DECLINED — 2026-11-17)
   *   → the driver is released at once, his fee refunded (not his doing), and
   *   the order goes to an operator as NEEDS_ATTENTION / CUSTOMER_PENDING with
   *   no driver: no automatic search, the customer has not decided. Before
   *   2026-11-17 the assignment was KEPT until an operator called back, which
   *   left the driver stuck and unable to take other work.
   * - any other reason (incl. NOT_SPECIFIED, sent by the app when the driver
   *   picked none in time) → the driver is released and a new automatic
   *   search starts without him, in this same transaction; the operator gets
   *   an informational alert. Falls back to the operator when an automatic
   *   search is impossible (no pickup coordinates).
   * - EVERY cancel refunds the driver's fee (2026-11-17) — he never set off.
   * - PRICE_NOT_AGREED carries what the driver asked (required) and what the
   *   customer offered (optional): the price the next driver has to meet.
   * PROBLEM never changes the order: an alert, and the operator decides.
   */
  async driverRequest(
    tx: Sql,
    orderId: number,
    driverId: number,
    input: { kind: 'CANCEL' | 'PROBLEM'; reason: string; comment?: string | null; driverPriceAmd?: number | null; customerPriceAmd?: number | null },
    settings: DispatchSettings,
  ): Promise<OrderRow> {
    const order = await lockOrder(tx, orderId)
    if (order.assignedDriverId !== driverId) throw new DispatchError('ORDER_NOT_FOUND')
    const driver: ActorRef = { type: 'DRIVER', id: driverId }
    const customer = input.kind === 'CANCEL' && CUSTOMER_CANCEL_REASONS.includes(input.reason)
    const redispatch = input.kind === 'CANCEL' && !customer && order.pickupLatitude !== null && order.pickupLongitude !== null
    // Every driver cancel gives the fee back (product decision 2026-11-17): he
    // cancels only before setting off, so the job was never done.
    const refundDriverFee = input.kind === 'CANCEL'
    const driverPriceAmd = input.driverPriceAmd ?? null
    const customerPriceAmd = input.customerPriceAmd ?? null
    // Decide BEFORE writing anything: a refused request leaves no trace.
    const planned = input.kind === 'CANCEL' ? planTransition('DRIVER_CANCEL_REQUEST', snapshotOf(order), 'DRIVER', { redispatch, customer }) : null
    if (order.status === 'COMPLETED' || order.status === 'CANCELLED') throw new DispatchError('INVALID_TRANSITION', { action: 'DRIVER_REQUEST', status: order.status })
    const open = await tx.query(`SELECT 1 FROM "OrderDriverRequest" WHERE "orderId" = $1::int AND "status" = 'OPEN'`, [orderId])
    if (open.length > 0) throw new DispatchError('REQUEST_ALREADY_OPEN')

    const [request] = await tx.query<{ id: number }>(
      `INSERT INTO "OrderDriverRequest" ("orderId", "driverId", "kind", "reason", "comment", "driverPriceAmd", "customerPriceAmd")
       VALUES ($1::int, $2::int, $3, $4::"OrderCancelReason", $5, $6::int, $7::int) RETURNING "id"`,
      [orderId, driverId, input.kind, input.reason, input.comment ?? null, driverPriceAmd, customerPriceAmd],
    )
    const requestId = toNumber(request.id)
    await recordEvent(tx, orderId, input.kind === 'CANCEL' ? 'DRIVER_CANCEL_REQUESTED' : 'DRIVER_PROBLEM_REPORTED', driver, {
      requestId,
      reason: input.reason,
      comment: input.comment ?? null,
      redispatch,
      customer,
      driverPriceAmd,
      customerPriceAmd,
    })

    if (planned && customer) {
      // Same alert kind as before, so the console's sound and banner fire; the
      // operator now calls the customer with the driver already free.
      await raiseAlert(tx, orderId, 'DRIVER_CANCEL_REQUEST', `driver-request:${requestId}`, { reason: input.reason, driverId, released: true })
      return this.release(tx, order, {
        to: planned.to,
        attentionKind: planned.attentionKind,
        actor: driver,
        reason: `DRIVER_CANCELLED: ${input.reason}`,
        restartSearch: false,
        resolution: 'RELEASED_TO_OPERATOR',
        settings,
        refundDriverFee: true,
      })
    }

    if (planned && redispatch) {
      // The request is answered by the system right away (resolution below);
      // the operator is told, not asked.
      await raiseAlert(tx, orderId, 'DRIVER_CANCELLED_REDISPATCHED', `driver-request:${requestId}`, { reason: input.reason, driverId, driverPriceAmd, customerPriceAmd })
      return this.release(tx, order, {
        to: planned.to,
        actor: driver,
        reason: `DRIVER_CANCELLED: ${input.reason}`,
        restartSearch: true,
        resolution: 'AUTO_REDISPATCHED',
        settings,
        refundDriverFee,
      })
    }

    const p = new Params()
    if (planned) {
      await bumpOrder(
        tx,
        orderId,
        [
          `"status" = 'NEEDS_ATTENTION'`,
          `"attentionKind" = 'DRIVER_CANCEL_REQUEST'`,
          `"statusBeforeAttention" = ${p.add(planned.statusBeforeAttention)}::"DispatchOrderStatus"`,
        ],
        p,
      )
    } else {
      await bumpOrder(tx, orderId, [], p)
    }
    await raiseAlert(tx, orderId, input.kind === 'CANCEL' ? 'DRIVER_CANCEL_REQUEST' : 'DRIVER_PROBLEM', `driver-request:${requestId}`, {
      reason: input.reason,
    })
    const updated = await lockOrder(tx, orderId)
    await notifyOrderChanged(tx, updated, `DRIVER_${input.kind}`)
    return updated
  }


  /**
   * The operator rates a COMPLETED job, 1–5 (2026-11-17), for the driver who
   * completed it; rating again replaces it. Information only — not dispatch.
   */
  async rate(tx: Sql, orderId: number, input: { score: number; comment?: string | null }, adminUserId: number): Promise<void> {
    const order = await lockOrder(tx, orderId)
    if (order.status !== 'COMPLETED') throw new DispatchError('INVALID_TRANSITION', { action: 'RATE', status: order.status })
    const [assignment] = await tx.query<{ id: number; driverId: number }>(
      `SELECT "id", "driverId" FROM "OrderAssignment" WHERE "orderId" = $1::int AND "endReason" = 'COMPLETED' ORDER BY "endedAt" DESC LIMIT 1`,
      [orderId],
    )
    if (!assignment) throw new DispatchError('INVALID_TRANSITION', { action: 'RATE', reason: 'no completed assignment' })
    await tx.query(
      `INSERT INTO "OrderRating" ("orderId", "assignmentId", "driverId", "score", "comment", "ratedByUserId")
       VALUES ($1::int, $2::int, $3::int, $4::smallint, $5, $6::int)
       ON CONFLICT ("orderId") DO UPDATE SET "score" = EXCLUDED."score", "comment" = EXCLUDED."comment",
         "ratedByUserId" = EXCLUDED."ratedByUserId", "updatedAt" = now()`,
      [orderId, assignment.id, assignment.driverId, input.score, input.comment?.trim() || null, adminUserId],
    )
    await recordEvent(tx, orderId, 'ORDER_RATED', { type: 'ADMIN', id: adminUserId }, { score: input.score, driverId: toNumber(assignment.driverId) })
  }

  /**
   * The driver has had the cancel screen open for minutes without sending it
   * (2026-11-17 — the 45 s auto-send was removed): tell the operator, once per
   * assignment, so he calls the driver. Changes nothing on the order.
   */
  async driverCancelStalled(tx: Sql, orderId: number, driverId: number): Promise<boolean> {
    const order = await lockOrder(tx, orderId)
    if (order.assignedDriverId !== driverId || order.activeAssignmentId === null) throw new DispatchError('ORDER_NOT_FOUND')
    return raiseAlert(tx, orderId, 'DRIVER_CANCEL_STALLED', `cancel-stalled:${order.activeAssignmentId}`, { driverId })
  }

  async flagAttention(tx: Sql, orderId: number, kind: AttentionKind, note: string, expectedVersion: number, adminUserId: number): Promise<OrderRow> {
    const order = await lockOrder(tx, orderId)
    checkVersion(order, expectedVersion)
    const planned = planTransition('FLAG_ATTENTION', snapshotOf(order), 'ADMIN', { attentionKind: kind })
    const p = new Params()
    await bumpOrder(
      tx,
      orderId,
      [
        `"status" = 'NEEDS_ATTENTION'`,
        `"attentionKind" = ${p.add(planned.attentionKind)}::"OrderAttentionKind"`,
        `"statusBeforeAttention" = ${p.add(planned.statusBeforeAttention)}::"DispatchOrderStatus"`,
      ],
      p,
    )
    await recordEvent(tx, orderId, 'ATTENTION_FLAGGED', { type: 'ADMIN', id: adminUserId }, { kind, note })
    const updated = await lockOrder(tx, orderId)
    await notifyOrderChanged(tx, updated, 'ATTENTION_FLAGGED')
    return updated
  }

  /** The driver stays: back to where the order was, the open request is closed */
  async resumeFromAttention(tx: Sql, orderId: number, note: string, expectedVersion: number, adminUserId: number): Promise<OrderRow> {
    const order = await lockOrder(tx, orderId)
    checkVersion(order, expectedVersion)
    const planned = planTransition('RESUME_FROM_ATTENTION', snapshotOf(order), 'ADMIN')
    await resolveOpenRequest(tx, orderId, adminUserId, 'RESUMED')
    const p = new Params()
    await bumpOrder(
      tx,
      orderId,
      [`"status" = ${p.add(planned.to)}::"DispatchOrderStatus"`, `"attentionKind" = NULL`, `"statusBeforeAttention" = NULL`],
      p,
    )
    await recordEvent(tx, orderId, 'ATTENTION_RESOLVED_RESUMED', { type: 'ADMIN', id: adminUserId }, { note, status: planned.to })
    const updated = await lockOrder(tx, orderId)
    if (updated.assignedDriverId) await pushToDriver(tx, updated, updated.assignedDriverId, 'RESUMED')
    await notifyOrderChanged(tx, updated, 'ATTENTION_RESOLVED')
    return updated
  }

  /**
   * The one safe way to take an order away from a driver: the operator
   * confirms the previous assignment is over, and — in the SAME transaction —
   * optionally starts a new search. There is no path that sends a second
   * truck while the first is still assigned.
   */
  async releaseAssignment(
    tx: Sql,
    orderId: number,
    input: { confirm: true; reason: string; restartSearch: boolean; expectedVersion: number; refundDriverFee?: boolean },
    adminUserId: number,
    settings: DispatchSettings,
  ): Promise<OrderRow> {
    if (input.confirm !== true) throw new DispatchError('VALIDATION_FAILED', { field: 'confirm' })
    const order = await lockOrder(tx, orderId)
    checkVersion(order, input.expectedVersion)
    const planned = planTransition('RELEASE_ASSIGNMENT', snapshotOf(order), 'ADMIN', { restartSearch: input.restartSearch })
    if (input.restartSearch) {
      assertDispatchable(order)
      assertAutoDispatchable(order)
    }
    return this.release(tx, order, {
      to: planned.to,
      actor: { type: 'ADMIN', id: adminUserId },
      reason: input.reason,
      restartSearch: input.restartSearch,
      resolution: 'ASSIGNMENT_RELEASED',
      settings,
      refundDriverFee: input.refundDriverFee === true,
    })
  }

  /**
   * Ends the active assignment and (optionally) starts a new automatic search
   * — ONE transaction, so there is never a moment with two trucks on the
   * order or none and no search. Shared by the operator's release and the
   * driver's own cancel (`driverRequest`, redispatch path). The new search
   * never re-offers the order to the driver who just left it, nor to anyone
   * who already REJECTED it.
   */
  private async release(
    tx: Sql,
    order: OrderRow,
    input: {
      to: OrderStatus
      actor: ActorRef
      reason: string
      restartSearch: boolean
      resolution: string
      settings: DispatchSettings
      refundDriverFee?: boolean
      /** Only with `to: NEEDS_ATTENTION` — a driverless attention (CUSTOMER_PENDING) */
      attentionKind?: AttentionKind | null
    },
  ): Promise<OrderRow> {
    const orderId = order.id
    const adminUserId = input.actor.type === 'ADMIN' ? input.actor.id : null
    // Driver wallet (2026-11-12): an OPERATOR took the order away before the
    // driver arrived → his fee comes back. His own cancel (actor DRIVER) does
    // not — unless the reason was the customer's (2026-11-17, refundDriverFee).
    const refund =
      input.actor.type === 'ADMIN' ? order.arrivedAt === null || input.refundDriverFee === true : input.actor.type === 'DRIVER' && input.refundDriverFee === true
    if (refund && order.activeAssignmentId !== null) {
      await refundOrderFee(tx, order.activeAssignmentId, `RELEASED: ${input.reason}`)
    }
    if (order.activeAssignmentId !== null) await voidPriceReview(tx, order.activeAssignmentId, adminUserId, input.reason)
    const releasedDriverId = await endActiveAssignment(tx, order, `RELEASED: ${input.reason}`, adminUserId)
    await resolveOpenRequest(tx, orderId, adminUserId, input.resolution)
    const p = new Params()
    const sets = [
      `"status" = ${p.add(input.to)}::"DispatchOrderStatus"`,
      input.attentionKind ? `"attentionKind" = ${p.add(input.attentionKind)}::"OrderAttentionKind"` : `"attentionKind" = NULL`,
      `"statusBeforeAttention" = NULL`,
      `"activeAssignmentId" = NULL`,
      `"assignedAt" = NULL`,
      `"enRouteAt" = NULL`,
      `"arrivedAt" = NULL`,
      // A negotiated price was agreed with the PREVIOUS driver.
      `"priceConfirmedAt" = CASE WHEN "pricingMode" = 'NEGOTIATION_REQUIRED' THEN NULL ELSE "priceConfirmedAt" END`,
      `"agreedPriceAmd" = CASE WHEN "pricingMode" = 'NEGOTIATION_REQUIRED' THEN NULL ELSE "agreedPriceAmd" END`,
      `"termsVersion" = "termsVersion" + 1`,
    ]
    await bumpOrder(tx, orderId, sets, p)
    await recordEvent(tx, orderId, 'ASSIGNMENT_RELEASED', input.actor, {
      releasedDriverId,
      reason: input.reason,
      restartSearch: input.restartSearch,
    })
    if (input.restartSearch) {
      const attemptId = await createAttempt(tx, orderId, 'AUTO', adminUserId, input.settings)
      // Not offered again in the new search: the driver who just left this
      // job (he is free for OTHER orders immediately), and drivers who
      // already said no to it.
      await tx.query(
        `INSERT INTO "DispatchCandidate" ("attemptId", "driverId", "batch", "rank", "straightLineMeters", "status", "skipReason")
         SELECT $1::int, x."driverId", -1, -1, 0, 'SKIPPED', x."why"
           FROM (
             SELECT $3::int AS "driverId", 'RELEASED_FROM_THIS_ORDER' AS "why" WHERE $3::int IS NOT NULL
             UNION
             SELECT DISTINCT f."driverId", 'REJECTED_THIS_ORDER' FROM "OrderOffer" f
              WHERE f."orderId" = $2::int AND f."status" = 'REJECTED' AND f."driverId" IS DISTINCT FROM $3::int
           ) x
         ON CONFLICT DO NOTHING`,
        [attemptId, orderId, releasedDriverId],
      )
      await recordEvent(tx, orderId, 'DISPATCH_STARTED', input.actor, { attemptId, afterRelease: true })
      await enqueue(tx, { topic: 'dispatch.advance', payload: { orderId, attemptId }, dedupeKey: `advance:${attemptId}:start` })
    }
    const updated = await lockOrder(tx, orderId)
    if (releasedDriverId) await pushToDriver(tx, updated, releasedDriverId, 'ASSIGNMENT_RELEASED')
    await notifyOrderChanged(tx, updated, 'ASSIGNMENT_RELEASED', releasedDriverId ? [releasedDriverId] : [])
    return updated
  }


  /** Pickup → destination road figures (computed, or typed by an operator — marked as such) */
  async setRoute(
    orderId: number,
    route: { meters: number; seconds: number | null; provider: string | null; manual: boolean; computedAt: Date; termsVersion: number },
    actor: ActorRef,
  ): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const order = await lockOrder(tx, orderId)
      // Computed for an older pickup/destination? Drop it.
      if (order.termsVersion !== route.termsVersion || order.destinationLatitude === null) return false
      await tx.query(
        `UPDATE "DispatchOrder" SET "routeMeters" = $2::int, "routeSeconds" = $3::int, "routeProvider" = $4,
                "routeManual" = $5::boolean, "routeComputedAt" = $6::timestamptz, "updatedAt" = now()
          WHERE "id" = $1::int`,
        [orderId, Math.round(route.meters), route.seconds === null ? null : Math.round(route.seconds), route.provider, route.manual, route.computedAt],
      )
      await recordEvent(tx, orderId, route.manual ? 'ROUTE_SET_MANUALLY' : 'ROUTE_COMPUTED', actor, {
        meters: route.meters,
        seconds: route.seconds,
        provider: route.provider,
      })
      return true
    })
  }

  // ─── Reads ────────────────────────────────────────────────────────────────

  async get(orderId: number): Promise<OrderRow | null> {
    return readOrder(this.db, orderId)
  }

  async list(filter: {
    statuses?: OrderStatus[]
    search?: string
    limit: number
    cursor?: { createdAt: Date; id: number } | null
  }): Promise<OrderRow[]> {
    const p = new Params()
    const where: string[] = ['true']
    if (filter.statuses && filter.statuses.length > 0) {
      where.push(`o."status"::text = ANY(${p.add(`{${filter.statuses.join(',')}}`)}::text[])`)
    }
    if (filter.search && filter.search.trim().length >= 2) {
      const term = `%${filter.search.trim().replace(/[\\%_]/g, (m) => `\\${m}`)}%`
      where.push(`(o."number" ILIKE ${p.add(term)} OR o."customerPhone" LIKE ${p.add(term)} OR o."pickupAddress" ILIKE ${p.add(term)})`)
    }
    if (filter.cursor) {
      where.push(`(o."createdAt", o."id") < (${p.add(filter.cursor.createdAt)}::timestamptz, ${p.add(filter.cursor.id)}::int)`)
    }
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT ${ORDER_COLUMNS} FROM "DispatchOrder" o WHERE ${where.join(' AND ')}
        ORDER BY o."createdAt" DESC, o."id" DESC LIMIT ${p.add(Math.min(Math.max(filter.limit, 1), 100))}::int`,
      p.values,
    )
    return rows.map(mapOrder)
  }

  async timeline(orderId: number): Promise<{ id: number; type: string; actorType: string; actorId: number | null; data: unknown; createdAt: string }[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT "id", "type", "actorType", "actorId", "data", "createdAt" FROM "OrderEvent" WHERE "orderId" = $1::int ORDER BY "id"`,
      [orderId],
    )
    return rows.map((row) => ({
      id: toNumber(row.id),
      type: String(row.type),
      actorType: String(row.actorType),
      actorId: row.actorId === null ? null : toNumber(row.actorId),
      data: row.data,
      createdAt: toDate(row.createdAt).toISOString(),
    }))
  }

  async activeOrderFor(driverId: number): Promise<OrderRow | null> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT ${ORDER_COLUMNS} FROM "DispatchOrder" o
         JOIN "OrderAssignment" a ON a."id" = o."activeAssignmentId"
        WHERE a."driverId" = $1::int AND a."endedAt" IS NULL`,
      [driverId],
    )
    return rows[0] ? mapOrder(rows[0]) : null
  }

  /**
   * The driver's own jobs, newest assignment first, paged by that assignment's
   * start (`before` = the previous page's last `assignedAt`).
   *
   * The cursor and the order are the SAME column. They used to differ — pages
   * were ordered by order id but cut by `startedAt < before`, and the app sent
   * the order's `createdAt` as `before` — so an order created earlier but
   * assigned later than the last row shown fell between two pages and was
   * never listed.
   */
  async historyFor(driverId: number, limit: number, before: Date | null): Promise<(OrderRow & { assignedStartedAt: Date })[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT * FROM (
          SELECT DISTINCT ON (o."id") ${ORDER_COLUMNS}, a."startedAt" AS "assignedStartedAt"
            FROM "OrderAssignment" a JOIN "DispatchOrder" o ON o."id" = a."orderId"
           WHERE a."driverId" = $1::int
           ORDER BY o."id" DESC, a."startedAt" DESC
        ) h
        WHERE ($2::timestamptz IS NULL OR h."assignedStartedAt" < $2::timestamptz)
        ORDER BY h."assignedStartedAt" DESC, h."id" DESC
        LIMIT $3::int`,
      [driverId, before, Math.min(Math.max(limit, 1), 50)],
    )
    return rows.map((row) => ({ ...mapOrder(row), assignedStartedAt: toDate(row.assignedStartedAt) }))
  }

  /**
   * Offers this driver let run out (2026-11, «Բաց թողնված» in the app):
   * EXPIRED only — not the ones he rejected, nor those withdrawn by dispatch.
   * Newest first, paged by the offer's `createdAt` (index
   * OrderOffer_driverId_createdAt_idx). `takenByOther`: someone else was
   * assigned afterwards (never WHO).
   */
  async missedOffersFor(driverId: number, limit: number, before: Date | null): Promise<MissedOfferRow[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT ${ORDER_COLUMNS},
              f."id" AS "offerId", f."createdAt" AS "offeredAt", f."expiresAt" AS "offerExpiresAt",
              f."deliveredAt" AS "offerDeliveredAt", f."closeReason" AS "offerCloseReason",
              f."roadMeters" AS "offerRoadMeters", f."etaSeconds" AS "offerEtaSeconds",
              f."straightLineMeters" AS "offerStraightLineMeters",
              EXISTS (SELECT 1 FROM "OrderAssignment" x WHERE x."orderId" = o."id" AND x."driverId" <> $1::int) AS "takenByOther"
         FROM "OrderOffer" f JOIN "DispatchOrder" o ON o."id" = f."orderId"
        WHERE f."driverId" = $1::int AND f."status" = 'EXPIRED'
          AND ($2::timestamptz IS NULL OR f."createdAt" < $2::timestamptz)
        ORDER BY f."createdAt" DESC, f."id" DESC
        LIMIT $3::int`,
      [driverId, before, Math.min(Math.max(limit, 1), 50)],
    )
    const optionalNumber = (value: unknown) => (value === null || value === undefined ? null : toNumber(value))
    return rows.map((row) => ({
      order: mapOrder(row),
      offerId: String(row.offerId),
      offeredAt: toDate(row.offeredAt),
      expiresAt: toDate(row.offerExpiresAt),
      deliveredAt: row.offerDeliveredAt === null || row.offerDeliveredAt === undefined ? null : toDate(row.offerDeliveredAt),
      closeReason: row.offerCloseReason === null || row.offerCloseReason === undefined ? null : String(row.offerCloseReason),
      roadMeters: optionalNumber(row.offerRoadMeters),
      etaSeconds: optionalNumber(row.offerEtaSeconds),
      straightLineMeters: optionalNumber(row.offerStraightLineMeters),
      takenByOther: row.takenByOther === true,
    }))
  }

  async openAlerts(limit: number): Promise<{ id: number; orderId: number; kind: string; data: unknown; createdAt: string }[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT "id", "orderId", "kind", "data", "createdAt" FROM "OrderAlert" WHERE "acknowledgedAt" IS NULL ORDER BY "createdAt" LIMIT $1::int`,
      [Math.min(limit, 200)],
    )
    return rows.map((row) => ({
      id: toNumber(row.id),
      orderId: toNumber(row.orderId),
      kind: String(row.kind),
      data: row.data,
      createdAt: toDate(row.createdAt).toISOString(),
    }))
  }

  async acknowledgeAlert(alertId: number, adminUserId: number): Promise<void> {
    await this.db.query(
      `UPDATE "OrderAlert" SET "acknowledgedAt" = now(), "acknowledgedBy" = $2::int WHERE "id" = $1::int AND "acknowledgedAt" IS NULL`,
      [alertId, adminUserId],
    )
  }
}

/** A minimum price the driver entered, waiting for an operator's call; the alert puts it on the console */
async function openPriceReview(tx: Sql, input: { orderId: number; assignmentId: number; driverId: number; priceAmd: number }): Promise<number> {
  const existing = await pendingPriceReview(tx, input.orderId)
  if (existing !== null) return existing
  const [row] = await tx.query<{ id: number }>(
    `INSERT INTO "OrderPriceReview" ("orderId", "assignmentId", "driverId", "priceAmd") VALUES ($1::int, $2::int, $3::int, $4::int) RETURNING "id"`,
    [input.orderId, input.assignmentId, input.driverId, input.priceAmd],
  )
  const id = toNumber(row.id)
  await raiseAlert(tx, input.orderId, 'PRICE_REVIEW', `price-review:${id}`, { reviewId: id, priceAmd: input.priceAmd, driverId: input.driverId })
  return id
}

/**
 * The driver who entered a minimum price left the order (2026-11-17): his
 * review is void, and its alert with it. Left PENDING it blocked the next
 * driver's minimum price (one pending review per order) and a CORRECT would
 * write a price onto another driver's negotiation. Not for a cancel or a
 * completion — the order keeps that driver's price, so the call still matters.
 */
async function voidPriceReview(tx: Sql, assignmentId: number, adminUserId: number | null, reason: string): Promise<void> {
  const rows = await tx.query<{ id: number }>(
    `UPDATE "OrderPriceReview" SET "status" = 'VOID', "resolvedAt" = now(), "resolvedByUserId" = $2::int, "note" = $3
      WHERE "assignmentId" = $1::int AND "status" = 'PENDING' RETURNING "id"`,
    [assignmentId, adminUserId, `ASSIGNMENT_RELEASED: ${reason}`],
  )
  for (const row of rows) {
    await tx.query(`UPDATE "OrderAlert" SET "acknowledgedAt" = now(), "acknowledgedBy" = $2::int WHERE "dedupeKey" = $1 AND "acknowledgedAt" IS NULL`, [
      `price-review:${toNumber(row.id)}`,
      adminUserId,
    ])
  }
}

/** A referrer must be a real, not-deleted app driver (2026-11-17) */
async function assertReferrer(tx: Sql, driverId: number): Promise<void> {
  const rows = await tx.query(`SELECT 1 FROM "FleetDriver" WHERE "id" = $1::int AND "status" <> 'DELETED'`, [driverId])
  if (rows.length === 0) throw new DispatchError('VALIDATION_FAILED', { field: 'referrerDriverId' })
}

/**
 * Referred orders (2026-11-17): a driver handed this order to us; another
 * driver completed it. The referrer gets walletReferralSharePercent of the
 * order's fee on his app balance, once.
 *
 * - The base is what the completing driver finally PAID (after settlements and
 *   refunds). While billing is off nothing was paid, so it is the fee the
 *   schedule would have charged for the final price — the referrer is paid the
 *   same either way (product decision).
 * - Waits while a minimum-price review is open (the fee may still change);
 *   resolvePriceReview calls this again.
 * - Nothing when the order is not COMPLETED, the referrer did the job himself,
 *   or the share rounds to 0 (a free order). Every outcome is in the timeline.
 * - Exactly once: checked here, and a unique index on the credit line.
 */
export async function creditReferrer(tx: Sql, orderId: number, assignmentId: number): Promise<'credited' | 'waiting' | 'skipped'> {
  const order = await lockOrder(tx, orderId)
  if (order.referrerDriverId === null || order.status !== 'COMPLETED') return 'skipped'
  const referrerId = order.referrerDriverId
  const already = await tx.query(`SELECT 1 FROM "WalletEntry" WHERE "orderId" = $1::int AND "kind" = 'REFERRAL_CREDIT'`, [orderId])
  if (already.length > 0) return 'skipped'
  const system: ActorRef = { type: 'SYSTEM', id: null }
  if (await pendingPriceReview(tx, orderId)) {
    await recordEvent(tx, orderId, 'REFERRAL_WAITING', system, { referrerDriverId: referrerId, why: 'PRICE_REVIEW' })
    return 'waiting'
  }
  const [assignment] = await tx.query<{ driverId: number }>(`SELECT "driverId" FROM "OrderAssignment" WHERE "id" = $1::int`, [assignmentId])
  if (assignment && toNumber(assignment.driverId) === referrerId) {
    await recordEvent(tx, orderId, 'REFERRAL_SKIPPED', system, { referrerDriverId: referrerId, why: 'REFERRER_DID_THE_JOB' })
    return 'skipped'
  }
  const settings = resolveSettings(await tx.query<{ key: string; value: unknown }>(`SELECT "key", "value" FROM "DispatchSetting"`))
  const paid = await netFeeOf(tx, assignmentId)
  const baseAmd = paid ?? orderFeeAmd(feePrice(order), feeRulesOf(settings))
  const shareAmd = referrerShareFor(baseAmd, { referrerSharePercent: settings.walletReferralSharePercent })
  if (shareAmd <= 0) {
    await recordEvent(tx, orderId, 'REFERRAL_SKIPPED', system, { referrerDriverId: referrerId, why: 'NO_FEE', baseAmd })
    return 'skipped'
  }
  const balanceAmd = await post(tx, {
    driverId: referrerId,
    kind: 'REFERRAL_CREDIT',
    amountAmd: shareAmd,
    orderId,
    note: `Ձեր փոխանցած պատվերը ավարտվեց · ${order.number}`,
  })
  await recordEvent(tx, orderId, 'REFERRAL_CREDITED', system, {
    referrerDriverId: referrerId,
    amountAmd: shareAmd,
    baseAmd,
    percent: settings.walletReferralSharePercent,
    billed: paid !== null,
  })
  await enqueueRealtime(tx, `wallet:referral:${orderId}`, [`driver:${referrerId}`], 'wallet.updated', { balanceAmd })
  await enqueue(tx, {
    topic: 'push.walletCredited',
    payload: { driverId: referrerId, amountAmd: shareAmd, balanceAmd },
    dedupeKey: `wallet-referral:${orderId}`,
    maxAttempts: 3,
  })
  return 'credited'
}

async function pendingPriceReview(tx: Sql, orderId: number): Promise<number | null> {
  const [row] = await tx.query<{ id: number }>(`SELECT "id" FROM "OrderPriceReview" WHERE "orderId" = $1::int AND "status" = 'PENDING'`, [orderId])
  return row ? toNumber(row.id) : null
}
