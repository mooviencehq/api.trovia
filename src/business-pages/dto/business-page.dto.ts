import { IsBoolean, IsObject, IsOptional, IsString } from 'class-validator';

export class CreateBusinessPageDto {
  @IsString()
  title: string;

  @IsOptional()
  @IsString()
  slug?: string;

  @IsOptional()
  @IsString()
  tagline?: string;

  @IsOptional()
  @IsString()
  about?: string;

  @IsOptional()
  @IsString()
  logoUrl?: string;

  @IsOptional()
  @IsString()
  coverUrl?: string;

  @IsOptional()
  @IsObject()
  services?: any;

  @IsOptional()
  @IsObject()
  gallery?: any;

  @IsOptional()
  @IsObject()
  contact?: any;

  @IsOptional()
  @IsString()
  accentColor?: string;

  @IsOptional()
  @IsString()
  layout?: string;

  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;
}

export class UpdateBusinessPageDto extends CreateBusinessPageDto {}