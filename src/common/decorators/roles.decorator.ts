import { SetMetadata } from '@nestjs/common';
import { AccountType } from '../../entities';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: AccountType[]) => SetMetadata(ROLES_KEY, roles);
