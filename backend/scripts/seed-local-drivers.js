/**
 * 20 sample drivers for local development: 5 with a running paid subscription,
 * 15 without, spread over Yerevan and every marz. Re-running recreates them;
 * `--remove` deletes them. Every one signs in at /login with SEED_PASSWORD.
 * Local databases only (assert-safe-environment.js).
 *
 *   npm run seed:local-drivers
 *   npm run seed:local-drivers -- --remove
 */
require('dotenv/config')
const { PrismaClient } = require('@prisma/client')
const bcrypt = require('bcrypt')
const { assertSafeDatabase } = require('./assert-safe-environment')

const PHONE_PREFIX = '+37499500'
const DAY_MS = 24 * 60 * 60 * 1000
const PAID_DAYS_LEFT = 25
const SEED_PASSWORD = 'test12345'

// [kind, slug, name, regionSlug, latitude, longitude, paid]
const PLACES = [
  ['district', 'arabkir', 'Արաբկիր', null, 40.205, 44.506, true],
  ['district', 'kentron', 'Կենտրոն', null, 40.179, 44.513, false],
  ['district', 'ajapnyak', 'Աջափնյակ', null, 40.196, 44.468, false],
  ['city', 'ashtarak', 'Աշտարակ', 'aragatsotn', 40.299, 44.362, false],
  ['city', 'artashat', 'Արտաշատ', 'ararat', 39.954, 44.551, false],
  ['city', 'masis', 'Մասիս', 'ararat', 40.065, 44.436, false],
  ['city', 'vagharshapat', 'Վաղարշապատ', 'armavir', 40.161, 44.291, false],
  ['city', 'sevan', 'Սևան', 'gegharkunik', 40.548, 44.948, false],
  ['city', 'gavar', 'Գավառ', 'gegharkunik', 40.354, 45.127, false],
  ['city', 'abovyan', 'Աբովյան', 'kotayk', 40.274, 44.626, true],
  ['city', 'hrazdan', 'Հրազդան', 'kotayk', 40.497, 44.766, false],
  ['city', 'vanadzor', 'Վանաձոր', 'lori', 40.813, 44.488, true],
  ['city', 'alaverdi', 'Ալավերդի', 'lori', 41.098, 44.674, false],
  ['city', 'gyumri', 'Գյումրի', 'shirak', 40.789, 43.847, true],
  ['city', 'kapan', 'Կապան', 'syunik', 39.207, 46.406, true],
  ['city', 'goris', 'Գորիս', 'syunik', 39.511, 46.341, false],
  ['city', 'ijevan', 'Իջևան', 'tavush', 40.879, 45.148, false],
  ['city', 'dilijan', 'Դիլիջան', 'tavush', 40.741, 44.863, false],
  ['city', 'yeghegnadzor', 'Եղեգնաձոր', 'vayots-dzor', 39.761, 45.333, false],
  ['city', 'jermuk', 'Ջերմուկ', 'vayots-dzor', 39.841, 45.669, false],
]

const FIRST_NAMES = ['Արամ', 'Կարեն', 'Դավիթ', 'Գոռ', 'Արմեն', 'Հայկ', 'Տիգրան', 'Սամվել', 'Վահե', 'Նարեկ']
const LAST_NAMES = ['Պետրոսյան', 'Հովհաննիսյան', 'Սարգսյան', 'Գրիգորյան', 'Մկրտչյան']
const BRANDS = [
  ['Isuzu', 'NQR'],
  ['Mercedes-Benz', 'Atego'],
  ['Hyundai', 'HD78'],
  ['Mitsubishi', 'Fuso Canter'],
  ['MAN', 'TGL'],
]
const SERVICES = ['car-transport', 'suv-transport', 'accident-transport', 'non-starting-transport']

const phoneOf = (index) => `${PHONE_PREFIX}${String(index + 1).padStart(3, '0')}`

function driverData(index) {
  const [kind, slug, name, regionSlug, latitude, longitude] = PLACES[index]
  const [brand, model] = BRANDS[index % BRANDS.length]
  const phone = phoneOf(index)
  return {
    slug: `local-${slug}-${index + 1}`,
    driverName: `${FIRST_NAMES[index % FIRST_NAMES.length]} ${LAST_NAMES[index % LAST_NAMES.length]}`,
    phone,
    whatsapp: index % 2 === 0 ? phone : null,
    telegram: index % 3 === 0 ? `local_driver_${index + 1}` : null,
    secondaryPhone: index % 4 === 0 ? `+3749960${String(index + 1).padStart(4, '0')}` : null,
    works24Hours: index % 2 === 0,
    workingHoursText: index % 2 === 0 ? null : '09:00 – 21:00',
    description: `Լոկալ նմուշ վարորդ (${name})։ Ստեղծված է scripts/seed-local-drivers.js-ով։`,
    vehicleBrand: brand,
    vehicleModel: model,
    vehicleYear: 2012 + (index % 12),
    vehicleType: index % 3 === 0 ? 'sliding-platform' : 'flatbed',
    capacityTons: [2.8, 3.5, 4.5][index % 3],
    wheelSkates: index % 3 === 1,
    regionSlug,
    citySlug: kind === 'city' ? slug : null,
    districtSlug: kind === 'district' ? slug : null,
    locationName: name,
    latitude,
    longitude,
    locationUpdatedAt: new Date(),
    services: index % 2 === 0 ? [...SERVICES, 'available-24-7'] : SERVICES.slice(0, 2),
    serviceAreas: [{ name, slug, type: kind }],
    priceCityCallout: 6000 + (index % 5) * 500,
    pricePerKm: 300 + (index % 4) * 50,
    isActive: true,
    deactivationReason: null,
  }
}

async function remove(prisma) {
  const { count } = await prisma.towTruck.deleteMany({ where: { phone: { startsWith: PHONE_PREFIX } } })
  console.log(`Removed ${count} local sample drivers.`)
}

async function seed(prisma) {
  await remove(prisma)
  const now = Date.now()
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10)
  for (let index = 0; index < PLACES.length; index++) {
    const data = driverData(index)
    const paid = PLACES[index][6]
    const truck = await prisma.towTruck.create({ data: { ...data, passwordHash, mustChangePassword: false } })
    if (paid) {
      const periodEnd = new Date(now + PAID_DAYS_LEFT * DAY_MS)
      await prisma.subscriptionPayment.create({
        data: {
          towTruckId: truck.id,
          kind: 'SUBSCRIPTION',
          planCode: 'ONE_MONTH',
          amount: 5000,
          currency: 'AMD',
          durationMonths: 1,
          periodStart: new Date(periodEnd.getTime() - 30 * DAY_MS),
          periodEnd,
          status: 'PAID',
        },
      })
    }

    const where = data.districtSlug ? `Երևան, ${data.locationName}` : data.locationName
    console.log(`  ${paid ? 'PAID  ' : 'unpaid'}  ${data.phone}  #${truck.id}  ${where}  /tow-trucks/${data.slug}`)
  }
  console.log(`\n${PLACES.filter((place) => place[6]).length} paid, ${PLACES.filter((place) => !place[6]).length} unpaid.`)
  console.log(`Password for all of them: ${SEED_PASSWORD} — http://localhost:3002/login`)
}

async function main() {
  assertSafeDatabase('seed local sample drivers')
  const prisma = new PrismaClient()
  try {
    if (process.argv.includes('--remove')) await remove(prisma)
    else await seed(prisma)
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
