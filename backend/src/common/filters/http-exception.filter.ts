import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Error interno del servidor';
    let error = 'Internal Server Error';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
        this.logger.error(
          `Error no controlado en ${request.method} ${request.path}`,
          exception.stack,
        );
      } else {
        const exceptionResponse = exception.getResponse();

        if (typeof exceptionResponse === 'string') {
          message = exceptionResponse;
        } else if (
          typeof exceptionResponse === 'object' &&
          exceptionResponse !== null
        ) {
          const body = exceptionResponse as Record<string, unknown>;
          const responseMessage = body.message;
          if (typeof responseMessage === 'string') {
            message = responseMessage;
          } else if (
            Array.isArray(responseMessage) &&
            responseMessage.every((item) => typeof item === 'string')
          ) {
            message = responseMessage;
          } else {
            message = exception.message;
          }
          error = typeof body.error === 'string' ? body.error : exception.name;
        }
      }
    } else if (exception instanceof Error) {
      message = 'Error interno del servidor';
      error = 'Internal Server Error';

      // Log errors inesperados
      this.logger.error(
        `Error no controlado en ${request.method} ${request.path}`,
        exception.stack,
      );
    }

    response.status(status).json({
      statusCode: status,
      message,
      error,
      timestamp: new Date().toISOString(),
      path: request.path,
    });
  }
}
