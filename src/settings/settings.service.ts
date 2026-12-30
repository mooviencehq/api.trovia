import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PlatformSetting } from '../entities';
import { SETTING_DEFAULTS, SettingKey } from './settings.defaults';

type Values = typeof SETTING_DEFAULTS;

/** Shows only the last 4 characters of provider secrets in admin responses. */
export function maskSecret(value?: string) {
  if (!value) return '';
  return `••••${value.slice(-4)}`;
}

export function maskProviderSecrets(value: any) {
  if (!value || typeof value !== 'object') return value;
  const cloove = value.cloove || {};
  return {
    ...value,
    cloove: {
      ...cloove,
      apiKey: maskSecret(cloove.apiKey),
      webhookSecret: maskSecret(cloove.webhookSecret),
    },
  };
}

/** Reads platform settings with defaults; values are cached for a few seconds. */
@Injectable()
export class SettingsService {
  private cache: { at: number; values: Map<string, any> } | null = null;

  constructor(@InjectRepository(PlatformSetting) private readonly repo: Repository<PlatformSetting>) {}

  private async load() {
    if (this.cache && Date.now() - this.cache.at < 5000) return this.cache.values;
    const rows = await this.repo.find();
    const values = new Map(rows.map((r) => [r.key, r.value]));
    this.cache = { at: Date.now(), values };
    return values;
  }

  async get<K extends SettingKey>(key: K): Promise<Values[K]> {
    const values = await this.load();
    const stored = values.get(key);
    const fallback = SETTING_DEFAULTS[key];
    if (stored === undefined || stored === null) return fallback;
    // Objects merge over the defaults so a newly added sub-key still has a value.
    if (typeof fallback === 'object' && !Array.isArray(fallback) && typeof stored === 'object') {
      return { ...(fallback as object), ...stored } as Values[K];
    }
    return stored as Values[K];
  }

  async all() {
    const values = await this.load();
    return Object.fromEntries(
      (Object.keys(SETTING_DEFAULTS) as SettingKey[]).map((key) => {
        const value = values.has(key) ? values.get(key) : SETTING_DEFAULTS[key];
        return [key, { value: key === 'payments.providers' ? maskProviderSecrets(value) : value, default: key === 'payments.providers' ? maskProviderSecrets(SETTING_DEFAULTS[key]) : SETTING_DEFAULTS[key], custom: values.has(key) }];
      }),
    );
  }

  async set(key: string, value: unknown) {
    if (!(key in SETTING_DEFAULTS)) throw new BadRequestException(`Unknown setting "${key}"`);
    const fallback = SETTING_DEFAULTS[key as SettingKey];
    const kind = (v: unknown) => (Array.isArray(v) ? 'array' : typeof v);
    if (kind(value) !== kind(fallback)) {
      throw new BadRequestException(`"${key}" must be a ${kind(fallback)}`);
    }
    if (typeof value === 'number' && (!Number.isFinite(value) || value < 0)) {
      throw new BadRequestException(`"${key}" must be a positive number`);
    }
    await this.repo.save(this.repo.create({ key, value }));
    this.cache = null;
    return this.all();
  }

  async reset(key: string) {
    await this.repo.delete({ key });
    this.cache = null;
    return this.all();
  }
}
