import { Injectable } from '@nestjs/common';

@Injectable()
export class AppService {
  getHello() {
    return {
      name: 'Trovia API',
      version: '1.0.0',
      docs: '/api/docs',
    };
  }
}
