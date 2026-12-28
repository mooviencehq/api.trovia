import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AccountType } from '../entities';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { InvoicesService } from './invoices.service';
import {
  CreateInvoiceDto,
  CreateInvoiceTemplateDto,
  UpdateInvoiceDto,
  UpdateInvoiceTemplateDto,
} from './dto/invoice.dto';

@ApiTags('Invoices')
@Controller('invoices')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Public()
  @Get('templates')
  @ApiOperation({ summary: 'List invoice templates' })
  listTemplates(@Query('all') all?: string) {
    return this.invoices.listTemplates(all !== 'true');
  }

  @Public()
  @Get('templates/:id')
  @ApiOperation({ summary: 'Get an invoice template' })
  getTemplate(@Param('id') id: string) {
    return this.invoices.getTemplate(id);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Post('templates')
  @ApiOperation({ summary: 'Admin: create invoice template' })
  createTemplate(@Body() dto: CreateInvoiceTemplateDto) {
    return this.invoices.createTemplate(dto);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Patch('templates/:id')
  @ApiOperation({ summary: 'Admin: update invoice template' })
  updateTemplate(@Param('id') id: string, @Body() dto: UpdateInvoiceTemplateDto) {
    return this.invoices.updateTemplate(id, dto);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Delete('templates/:id')
  @ApiOperation({ summary: 'Admin: delete invoice template' })
  deleteTemplate(@Param('id') id: string) {
    return this.invoices.deleteTemplate(id);
  }

  @ApiBearerAuth('access-token')
  @Get()
  @ApiOperation({ summary: 'List my invoices' })
  listInvoices(@CurrentUser('id') userId: string) {
    return this.invoices.listInvoices(userId);
  }

  @ApiBearerAuth('access-token')
  @Get(':id')
  @ApiOperation({ summary: 'Get an invoice' })
  getInvoice(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.invoices.getInvoice(id, userId);
  }

  @ApiBearerAuth('access-token')
  @Post()
  @ApiOperation({ summary: 'Create an invoice' })
  createInvoice(@CurrentUser('id') userId: string, @Body() dto: CreateInvoiceDto) {
    return this.invoices.createInvoice(userId, dto);
  }

  @ApiBearerAuth('access-token')
  @Patch(':id')
  @ApiOperation({ summary: 'Update an invoice' })
  updateInvoice(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateInvoiceDto,
  ) {
    return this.invoices.updateInvoice(id, userId, dto);
  }

  @ApiBearerAuth('access-token')
  @Delete(':id')
  @ApiOperation({ summary: 'Delete an invoice' })
  deleteInvoice(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.invoices.deleteInvoice(id, userId);
  }
}