import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MessageType } from '@prisma/client';
import { IsEnum, IsOptional, IsString } from 'class-validator';

export class CreateThreadDto {
  @ApiProperty()
  @IsString()
  workerId: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  jobId?: string;
}

export class SendMessageDto {
  @ApiProperty()
  @IsString()
  threadId: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  content?: string;

  @ApiPropertyOptional({ enum: MessageType })
  @IsEnum(MessageType)
  @IsOptional()
  type?: MessageType;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  mediaUrl?: string;
}
