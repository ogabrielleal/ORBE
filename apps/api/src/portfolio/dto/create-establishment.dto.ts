import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsOptional, IsString, IsUUID, Length, Matches, MaxLength } from 'class-validator';

export class CreateEstablishmentDto {
  @IsUUID()
  clientAccountId!: string;

  @Transform(({ value }) => typeof value === 'string' ? value.toUpperCase().replace(/[^A-Z0-9]/g, '') : value)
  @IsString()
  @Matches(/^[A-Z0-9]{12}[0-9]{2}$/)
  cnpj!: string;

  @IsString()
  @Length(2, 180)
  legalName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  tradeName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  taxRegimeCode?: string;

  @IsOptional()
  @IsString()
  @Length(2, 2)
  state?: string;

  @IsOptional()
  @Matches(/^\d{7}$/)
  municipalityCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  stateRegistration?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  municipalRegistration?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @Matches(/^\d{7}$/, { each: true })
  cnaes?: string[];
}
