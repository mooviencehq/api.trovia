import {
  Patch,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { MessagesService } from './messages.service';
import { CreateThreadDto, SendMessageDto } from './dto/messages.dto';

@ApiTags('Messages')
@ApiBearerAuth('access-token')
@Controller('messages')
export class MessagesController {
  constructor(private readonly messages: MessagesService) {}

  @Get('threads')
  @ApiOperation({ summary: 'List my conversations' })
  threads(@CurrentUser('id') userId: string) {
    return this.messages.listThreads(userId);
  }

  @Post('threads')
  @ApiOperation({ summary: 'Start a conversation' })
  createThread(@CurrentUser('id') userId: string, @Body() dto: CreateThreadDto) {
    return this.messages.createThread(userId, dto);
  }

  @Get('threads/:id')
  @ApiOperation({ summary: 'Get a conversation with messages' })
  thread(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Query('page') page = 1,
    @Query('limit') limit = 30,
  ) {
    return this.messages.getThread(userId, id, Number(page), Number(limit));
  }

  @Post('send')
  @ApiOperation({ summary: 'Send a message' })
  send(@CurrentUser('id') userId: string, @Body() dto: SendMessageDto) {
    return this.messages.send(userId, dto);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Count unread messages' })
  unread(@CurrentUser('id') userId: string) {
    return this.messages.unreadCount(userId).then((count) => ({ count }));
  }

  @Patch('threads/:id/read')
  markRead(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.messages.markRead(id, userId);
  }
}
