import { IsOptional, IsString, Length, MaxLength } from 'class-validator';

export class CreateClientAccountDto {
  @IsString()
  @Length(2, 180)
  legalName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  tradeName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  externalCode?: string;
}
