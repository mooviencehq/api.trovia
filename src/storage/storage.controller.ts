import {
  Body,
  Controller,
  Delete,
  Param,
  Post,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { StorageService } from './storage.service';

@ApiTags('Storage')
@ApiBearerAuth('access-token')
@Controller('storage')
export class StorageController {
  constructor(private readonly storage: StorageService) {}

  @Post('upload')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
        folder: { type: 'string' },
      },
    },
  })
  @ApiOperation({ summary: 'Upload an image, video or document to Cloudinary' })
  upload(
    @UploadedFile() file: Express.Multer.File,
    @Body('folder') folder?: string,
  ) {
    return this.storage.upload(file, folder || 'trovia/uploads');
  }

  @Post('upload-many')
  @UseInterceptors(FilesInterceptor('files', 8))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        files: { type: 'array', items: { type: 'string', format: 'binary' } },
        folder: { type: 'string' },
      },
    },
  })
  @ApiOperation({ summary: 'Upload up to 8 files at once' })
  async uploadMany(
    @UploadedFiles() files: Express.Multer.File[],
    @Body('folder') folder?: string,
  ) {
    const results = await Promise.all(
      (files || []).map((file) =>
        this.storage.upload(file, folder || 'trovia/uploads'),
      ),
    );
    return results;
  }

  @Delete(':publicId')
  @ApiOperation({ summary: 'Delete an uploaded asset by public id' })
  remove(@Param('publicId') publicId: string) {
    return this.storage.remove(publicId);
  }
}
