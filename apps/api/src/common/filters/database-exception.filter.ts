import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
@Catch()
export class DatabaseExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    if (exception instanceof HttpException) {
      const response=host.switchToHttp().getResponse<Response>();
      response.status(exception.getStatus()).json(exception.getResponse());
      return;
    }
    const code=typeof exception==='object'&&exception!==null&&'code' in exception?(exception as {code:string}).code:'';
    const messageByCode:Record<string,{status:number;message:string}>={
      '23505':{status:HttpStatus.CONFLICT,message:'Registro duplicado. Verifique os dados informados.'},
      '23503':{status:HttpStatus.BAD_REQUEST,message:'Relacionamento inválido. Verifique se o registro relacionado pertence ao escritório ativo.'},
      '23514':{status:HttpStatus.BAD_REQUEST,message:'Um dos campos não atende às regras de validação.'},
      '22P02':{status:HttpStatus.BAD_REQUEST,message:'Formato de identificador ou valor inválido.'},
      '42501':{status:HttpStatus.FORBIDDEN,message:'Operação não autorizada.'},
      'P0002':{status:HttpStatus.NOT_FOUND,message:'Registro não encontrado ou indisponível.'}
    };
    const mapped=messageByCode[code];
    const response=host.switchToHttp().getResponse<Response>();
    response.status(mapped?.status??HttpStatus.INTERNAL_SERVER_ERROR).json({statusCode:mapped?.status??HttpStatus.INTERNAL_SERVER_ERROR,message:mapped?.message??'Erro interno. Consulte o identificador de suporte e os logs operacionais.'});
  }
}
