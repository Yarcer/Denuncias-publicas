import { Injectable } from '@nestjs/common';

@Injectable()
export class AppService {
  getHello() {
    return {
      name: 'Denuncias Públicas API',
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  }
}
