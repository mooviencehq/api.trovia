import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  Community,
  Lga,
  State,
  Ward,
} from '../entities';
import {
  CreateCommunityDto,
  CreateLgaDto,
  CreateStateDto,
  CreateWardDto,
  VerifyLocationDto,
} from './dto/locations.dto';
import { relationsOf } from '../common/utils/relations';

function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

@Injectable()
export class LocationsService {
  constructor(
    @InjectRepository(State) private readonly statesRepo: Repository<State>,
    @InjectRepository(Lga) private readonly lgasRepo: Repository<Lga>,
    @InjectRepository(Ward) private readonly wardsRepo: Repository<Ward>,
    @InjectRepository(Community) private readonly communitiesRepo: Repository<Community>,
  ) {}

  states() {
    return this.statesRepo.find({ order: { name: 'ASC' } });
  }

  async lgas(stateId: string) {
    const state = await this.statesRepo.findOne({ where: { id: stateId } });
    if (!state) throw new NotFoundException('State not found');
    return this.lgasRepo.find({ where: { stateId }, order: { name: 'ASC' } });
  }

  async wards(lgaId: string) {
    const lga = await this.lgasRepo.findOne({ where: { id: lgaId } });
    if (!lga) throw new NotFoundException('LGA not found');
    return this.wardsRepo.find({ where: { lgaId }, order: { name: 'ASC' } });
  }

  async communities(wardId: string) {
    const ward = await this.wardsRepo.findOne({ where: { id: wardId } });
    if (!ward) throw new NotFoundException('Ward not found');
    return this.communitiesRepo.find({ where: { wardId }, order: { name: 'ASC' } });
  }

  async verifyLocation(userId: string, dto: VerifyLocationDto) {
    const community = await this.communitiesRepo.findOne({
      where: { id: dto.communityId },
      relations: relationsOf(['ward', 'ward.lga']),
    });
    if (!community) throw new NotFoundException('Community not found');

    if (
      dto.latitude != null &&
      dto.longitude != null &&
      community.latitude != null &&
      community.longitude != null
    ) {
      const km = distanceKm(
        { lat: dto.latitude, lng: dto.longitude },
        { lat: community.latitude, lng: community.longitude },
      );
      if (km > 25) {
        throw new BadRequestException(
          'GPS coordinates are too far from the selected community',
        );
      }
    }

    const ward = community.ward;
    const lga = ward.lga;

    // update user location via UsersService? We'll need UserRepository. To avoid circular, inject User repo here.
    return { communityId: community.id, wardId: ward.id, lgaId: lga.id, stateId: lga.stateId };
  }

  createState(dto: CreateStateDto) {
    return this.statesRepo.save(this.statesRepo.create(dto));
  }

  createLga(dto: CreateLgaDto) {
    return this.lgasRepo.save(this.lgasRepo.create(dto));
  }

  createWard(dto: CreateWardDto) {
    return this.wardsRepo.save(this.wardsRepo.create(dto));
  }

  createCommunity(dto: CreateCommunityDto) {
    return this.communitiesRepo.save(this.communitiesRepo.create(dto));
  }

  async removeState(id: string) {
    await this.statesRepo.delete(id);
    return { message: 'State deleted' };
  }

  async removeLga(id: string) {
    await this.lgasRepo.delete(id);
    return { message: 'LGA deleted' };
  }

  async removeWard(id: string) {
    await this.wardsRepo.delete(id);
    return { message: 'Ward deleted' };
  }

  async removeCommunity(id: string) {
    await this.communitiesRepo.delete(id);
    return { message: 'Community deleted' };
  }
}
