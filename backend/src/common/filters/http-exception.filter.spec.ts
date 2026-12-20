import { ArgumentsHost, HttpException, Logger } from '@nestjs/common';
import { GlobalExceptionFilter } from './http-exception.filter';

describe('GlobalExceptionFilter', () => {
  it.each([
    new Error('database connection details'),
    new HttpException('database connection details', 500),
  ])(
    'hides unexpected error details and query parameters from the response',
    (exception) => {
      const responseBody: unknown[] = [];
      const response = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn((body: unknown) => {
          responseBody.push(body);
        }),
      };
      const request = {
        method: 'GET',
        path: '/api/reports',
        url: '/api/reports?token=private',
      };
      const host = {
        switchToHttp: () => ({
          getResponse: () => response,
          getRequest: () => request,
        }),
      } as unknown as ArgumentsHost;
      const logger = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);

      try {
        new GlobalExceptionFilter().catch(exception, host);

        expect(response.status).toHaveBeenCalledWith(500);
        expect(responseBody[0]).toMatchObject(
          expect.objectContaining({
            message: 'Error interno del servidor',
            error: 'Internal Server Error',
            path: '/api/reports',
          }),
        );
        expect(JSON.stringify(responseBody[0])).not.toContain(
          'database connection details',
        );
        expect(JSON.stringify(responseBody[0])).not.toContain('private');
      } finally {
        logger.mockRestore();
      }
    },
  );
});
