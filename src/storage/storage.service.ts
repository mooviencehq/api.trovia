import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinary } from 'cloudinary';
import { Readable } from 'stream';

export type UploadedFileResult = {
  url: string;
  secureUrl: string;
  publicId: string;
  format?: string;
  resourceType: string;
  bytes: number;
};

@Injectable()
export class StorageService {
  constructor(private readonly config: ConfigService) {
    cloudinary.config({
      cloud_name: this.config.get<string>('CLOUDINARY_CLOUD_NAME'),
      api_key: this.config.get<string>('CLOUDINARY_API_KEY'),
      api_secret: this.config.get<string>('CLOUDINARY_API_SECRET'),
      secure: true,
    });
  }

  async upload(
    file: Express.Multer.File | undefined,
    folder = 'trovia/uploads',
  ): Promise<UploadedFileResult> {
    if (!file?.buffer) throw new BadRequestException('No file provided');
    if (file.size > 10 * 1024 * 1024) {
      throw new BadRequestException('File is larger than 10MB');
    }

    const resourceType = file.mimetype.startsWith('video/')
      ? 'video'
      : file.mimetype.startsWith('image/')
        ? 'image'
        : 'raw';

    return new Promise<UploadedFileResult>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder,
          resource_type: resourceType,
          // Compress large images for portfolios/attachments.
          transformation:
            resourceType === 'image'
              ? [{ width: 1600, height: 1600, crop: 'limit', quality: 'auto' }]
              : undefined,
        },
        (error, result) => {
          if (error || !result) {
            reject(new BadRequestException(error?.message || 'Upload failed'));
            return;
          }
          resolve({
            url: result.url,
            secureUrl: result.secure_url,
            publicId: result.public_id,
            format: result.format,
            resourceType: result.resource_type,
            bytes: result.bytes,
          });
        },
      );
      Readable.from(file.buffer).pipe(stream);
    });
  }

  async remove(publicId: string, resourceType = 'image') {
    const result = await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType as 'image' | 'video' | 'raw',
    });
    return result;
  }
}
