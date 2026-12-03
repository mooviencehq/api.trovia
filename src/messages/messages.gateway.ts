import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { MessagesService } from './messages.service';
import { SendMessageDto } from './dto/messages.dto';

@WebSocketGateway({
  namespace: '/messages',
  cors: { origin: '*' },
})
export class MessagesGateway implements OnGatewayConnection {
  @WebSocketServer()
  server: Server;

  constructor(
    private readonly jwt: JwtService,
    private readonly messages: MessagesService,
  ) {}

  handleConnection(client: Socket) {
    const token =
      (client.handshake.auth?.token as string) ||
      (client.handshake.query?.token as string);
    if (!token) {
      client.disconnect();
      return;
    }
    try {
      const payload = this.jwt.verify(token, {
        secret: process.env.JWT_SECRET,
      });
      client.data.userId = payload.sub;
      client.join(`user:${payload.sub}`);
    } catch {
      client.disconnect();
    }
  }

  @SubscribeMessage('thread:join')
  async joinThread(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { threadId: string },
  ) {
    const userId = client.data.userId as string;
    try {
      await this.messages.getThread(userId, body.threadId, 1, 1);
      client.join(`thread:${body.threadId}`);
      return { event: 'thread:joined', data: { threadId: body.threadId } };
    } catch {
      return { event: 'thread:error', data: { message: 'Not allowed' } };
    }
  }

  @SubscribeMessage('message:send')
  async send(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: SendMessageDto,
  ) {
    const userId = client.data.userId as string;
    const message = await this.messages.send(userId, body);
    this.server
      .to(`thread:${body.threadId}`)
      .emit('message:new', { threadId: body.threadId, message });
    this.server
      .to(`user:${body.threadId}`)
      .emit('message:new', { threadId: body.threadId, message });
    return { event: 'message:sent', data: message };
  }
}
