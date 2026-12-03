import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AccountType } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import {
  CreateCommunityDto,
  CreateLgaDto,
  CreateStateDto,
  CreateWardDto,
  VerifyLocationDto,
} from './dto/locations.dto';
import { LocationsService } from './locations.service';

@ApiTags('Locations')
@Controller('locations')
export class LocationsController {
  constructor(private readonly locations: LocationsService) {}

  @Public()
  @Get('states')
  @ApiOperation({ summary: 'List states' })
  states() {
    return this.locations.states();
  }

  @Public()
  @Get('states/:stateId/lgas')
  @ApiOperation({ summary: 'List LGAs in a state' })
  lgas(@Param('stateId') stateId: string) {
    return this.locations.lgas(stateId);
  }

  @Public()
  @Get('lgas/:lgaId/wards')
  @ApiOperation({ summary: 'List wards in an LGA' })
  wards(@Param('lgaId') lgaId: string) {
    return this.locations.wards(lgaId);
  }

  @Public()
  @Get('wards/:wardId/communities')
  @ApiOperation({ summary: 'List communities in a ward' })
  communities(@Param('wardId') wardId: string) {
    return this.locations.communities(wardId);
  }

  @ApiBearerAuth('access-token')
  @Post('verify')
  @ApiOperation({ summary: 'Verify and store the current user location' })
  verify(@CurrentUser('id') userId: string, @Body() dto: VerifyLocationDto) {
    return this.locations.verifyLocation(userId, dto);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Post('states')
  @ApiOperation({ summary: 'Admin: create a state' })
  createState(@Body() dto: CreateStateDto) {
    return this.locations.createState(dto);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Post('lgas')
  @ApiOperation({ summary: 'Admin: create an LGA' })
  createLga(@Body() dto: CreateLgaDto) {
    return this.locations.createLga(dto);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Post('wards')
  @ApiOperation({ summary: 'Admin: create a ward' })
  createWard(@Body() dto: CreateWardDto) {
    return this.locations.createWard(dto);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Post('communities')
  @ApiOperation({ summary: 'Admin: create a community' })
  createCommunity(@Body() dto: CreateCommunityDto) {
    return this.locations.createCommunity(dto);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Delete('states/:id')
  removeState(@Param('id') id: string) {
    return this.locations.removeState(id);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Delete('lgas/:id')
  removeLga(@Param('id') id: string) {
    return this.locations.removeLga(id);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Delete('wards/:id')
  removeWard(@Param('id') id: string) {
    return this.locations.removeWard(id);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Delete('communities/:id')
  removeCommunity(@Param('id') id: string) {
    return this.locations.removeCommunity(id);
  }
}
