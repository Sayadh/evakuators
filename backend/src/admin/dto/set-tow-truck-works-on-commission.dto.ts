import { IsBoolean } from 'class-validator'

/** On commission (we hand them jobs), or by the monthly payment only — see TowTruck.worksOnCommission */
export class SetTowTruckWorksOnCommissionDto {
  @IsBoolean()
  worksOnCommission!: boolean
}
