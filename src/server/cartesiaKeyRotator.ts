/**
 * Cartesia Paid Key Manager (Dedicated to Paid Model V4 & Voice Cloning)
 * All free Cartesia key pooling / rotation has been removed.
 */

import fs from 'fs';
import path from 'path';
import os from 'os';

const USAGE_STATE_PATH = path.join(os.tmpdir(), 'playvear_cartesia_usage.json');

export interface KeyPoolItem {
  id: string;
  index: number;
  label: string;
  maskedKey: string;
  source: 'env' | 'custom';
  charCountUsed: number;
  maxCharsLimit: number;
  status: 'active' | 'standby' | 'exhausted' | 'rate_limited' | 'error';
  lastUsedAt: string | null;
  errorMessage?: string;
  accountEmail?: string;
  accountDetails?: string;
  customVoicesCount?: number;
  adminKeyMasked?: string;
  cachedCredits?: any;
}

class CartesiaKeyRotator {
  private paidKey: {
    rawKey: string;
    item: KeyPoolItem;
  } | null = null;

  private accountDetailsMap: Map<string, { email: string; details?: string }> = new Map();
  private adminKeysMap: Map<number | string, { rawKey: string; cachedCredits?: any }> = new Map();
  private keyVoicesMap: Map<number | 'paid', any[]> = new Map();

  constructor() {
    this.reloadEnvironmentKeys();
    this.init().catch((err) => console.warn('Cartesia paid key init warning:', err));
  }

  private async init() {
    await this.loadUsageFromServerState();
    await this.refreshVoiceCounts();
  }

  private async loadUsageFromServerState() {
    try {
      if (!fs.existsSync(USAGE_STATE_PATH)) return;
      const raw = fs.readFileSync(USAGE_STATE_PATH, 'utf8');
      const parsed = JSON.parse(raw || '{}');
      if (!parsed || typeof parsed !== 'object') return;

      for (const data of Object.values(parsed) as any[]) {
        if (!data || typeof data !== 'object') continue;
        if (data.isPaid === true && this.paidKey) {
          this.paidKey.item.charCountUsed = Number(data.charCountUsed) || 0;
          if (data.lastUsedAt) this.paidKey.item.lastUsedAt = data.lastUsedAt;
        }
      }
    } catch (err) {
      console.warn('[CartesiaPaidKey] Could not read server usage state:', err);
    }
  }

  private async savePaidUsageToServerState() {
    if (!this.paidKey) return;
    try {
      let existing: Record<string, any> = {};
      if (fs.existsSync(USAGE_STATE_PATH)) {
        try {
          existing = JSON.parse(fs.readFileSync(USAGE_STATE_PATH, 'utf8') || '{}') || {};
        } catch {
          existing = {};
        }
      }
      existing['key_paid'] = {
        id: this.paidKey.item.id,
        index: 0,
        label: this.paidKey.item.label,
        isPaid: true,
        charCountUsed: this.paidKey.item.charCountUsed,
        maxCharsLimit: this.paidKey.item.maxCharsLimit,
        lastUsedAt: this.paidKey.item.lastUsedAt,
        updatedAt: new Date().toISOString(),
      };
      fs.writeFileSync(USAGE_STATE_PATH, JSON.stringify(existing, null, 2));
    } catch (err) {
      console.warn('[CartesiaPaidKey] Could not save server usage state:', err);
    }
  }

  public reloadEnvironmentKeys(_clientCustomKeys: string[] = [], customPaidKey?: string) {
    const paidEnvKey =
      (customPaidKey && customPaidKey.trim().length > 10 ? customPaidKey.trim() : null) ||
      process.env.PAID_CARTESIA_API?.trim() ||
      process.env.PAID_CARTESIA_API_KEY?.trim() ||
      process.env.PAID_CARTESIA_KEY?.trim() ||
      process.env.CARTESIA_PAID_API_KEY?.trim() ||
      process.env.CARTESIA_PAID_API?.trim() ||
      process.env.CARTESIA_PAID_KEY?.trim() ||
      null;

    const paidAccountEmail =
      this.accountDetailsMap.get('paid')?.email ||
      process.env.PAID_CARTESIA_EMAIL?.trim() ||
      process.env.CARTESIA_PAID_ACCOUNT_EMAIL?.trim() ||
      process.env.CARTESIA_PAID_EMAIL?.trim() ||
      process.env.CARTESIA_PAID_ACCOUNT?.trim() ||
      'cartesia.paid@account.com';

    if (paidEnvKey && paidEnvKey.length > 10) {
      const existingAdmin = this.adminKeysMap.get(0)?.rawKey || this.adminKeysMap.get('paid')?.rawKey;
      const envAdminKey =
        process.env.PAID_CARTESIA_ADMIN_KEY?.trim() ||
        process.env.PAID_CARTESIA_ADMIN_API_KEY?.trim() ||
        process.env.CARTESIA_PAID_ADMIN_API_KEY?.trim() ||
        process.env.CARTESIA_PAID_ADMIN_KEY?.trim() ||
        process.env.CARTESIA_ADMIN_KEY_PAID?.trim() ||
        process.env.CARTESIA_ADMIN_API_KEY?.trim() ||
        process.env.CARTESIA_ADMIN_KEY?.trim() ||
        (paidEnvKey.startsWith('sk_car_admin_') ? paidEnvKey : null);

      const effectiveAdmin = existingAdmin || envAdminKey;
      if (effectiveAdmin) {
        this.adminKeysMap.set(0, { rawKey: effectiveAdmin, cachedCredits: this.adminKeysMap.get(0)?.cachedCredits || this.paidKey?.item.cachedCredits });
        this.adminKeysMap.set('paid', { rawKey: effectiveAdmin, cachedCredits: this.adminKeysMap.get('paid')?.cachedCredits || this.paidKey?.item.cachedCredits });
      }

      this.paidKey = {
        rawKey: paidEnvKey,
        item: {
          id: 'cartesia_paid_key',
          index: 0,
          label: '💎 Cartesia Paid API (Dedicated - Voice Clone & V4)',
          maskedKey: this.maskKey(paidEnvKey),
          source: 'env',
          charCountUsed: this.paidKey?.item.charCountUsed || 0,
          maxCharsLimit: 1000000,
          status: 'active',
          lastUsedAt: this.paidKey?.item.lastUsedAt || null,
          accountEmail: paidAccountEmail,
          accountDetails: this.accountDetailsMap.get('paid')?.details || 'Model V4 Dedicated Paid Account',
          customVoicesCount: this.paidKey?.item.customVoicesCount ?? 0,
          adminKeyMasked: effectiveAdmin ? this.maskKey(effectiveAdmin) : this.paidKey?.item.adminKeyMasked,
          cachedCredits: this.paidKey?.item.cachedCredits || this.adminKeysMap.get(0)?.cachedCredits,
        },
      };
    }
  }

  private maskKey(key: string): string {
    if (!key || key.length < 12) return 'sk_car_***';
    const prefix = key.startsWith('sk_car_') ? 'sk_car_' : '';
    const clean = key.startsWith('sk_car_') ? key.substring(7) : key;
    if (clean.length > 8) {
      return `${prefix}${clean.substring(0, 4)}...${clean.substring(clean.length - 4)}`;
    }
    return `${key.substring(0, 8)}...${key.substring(key.length - 4)}`;
  }

  public getActiveKey(): { rawKey: string; index: number; poolSize: number } | null {
    return null;
  }

  public getKeyByIndex(index?: number | string): { rawKey: string; index: number; label: string; item: KeyPoolItem } | null {
    if (index === 0 || index === 'paid' || index === '0') {
      const pk = this.getPaidKey();
      if (pk) {
        return {
          rawKey: pk.rawKey,
          index: 0,
          label: pk.item.label,
          item: { ...pk.item },
        };
      }
    }
    return null;
  }

  public recordUsage(usedChars: number, isPaid: boolean = false): { rotated: boolean; currentChars: number } {
    if (isPaid && this.paidKey) {
      this.paidKey.item.charCountUsed += usedChars;
      this.paidKey.item.lastUsedAt = new Date().toISOString();
      this.savePaidUsageToServerState();
      return { rotated: false, currentChars: this.paidKey.item.charCountUsed };
    }
    return { rotated: false, currentChars: 0 };
  }

  public markFailureAndRotate(_status: number, _errorMsg: string): null {
    return null;
  }

  public async resetKeyUsage(index?: number | 'paid') {
    if ((index === undefined || index === 'paid' || index === 0) && this.paidKey) {
      this.paidKey.item.charCountUsed = 0;
      this.savePaidUsageToServerState();
    }
  }

  public switchActiveKey(_index: number): boolean {
    return false;
  }

  public getPaidKey(): { rawKey: string; item: KeyPoolItem } | null {
    if (!this.paidKey) {
      this.reloadEnvironmentKeys();
    }
    return this.paidKey;
  }

  public setCustomPaidKey(key: string) {
    const clean = key ? key.trim() : '';
    if (clean.length > 10) {
      const paidAccountEmail =
        this.accountDetailsMap.get('paid')?.email ||
        process.env.CARTESIA_PAID_ACCOUNT_EMAIL?.trim() ||
        'cartesia.paid@account.com';
      this.paidKey = {
        rawKey: clean,
        item: {
          id: 'cartesia_paid_key',
          index: 0,
          label: '💎 Cartesia Paid API (Voice Clone Enabled)',
          maskedKey: this.maskKey(clean),
          source: 'custom',
          charCountUsed: 0,
          maxCharsLimit: 1000000,
          status: 'active',
          lastUsedAt: null,
          accountEmail: paidAccountEmail,
          accountDetails: this.accountDetailsMap.get('paid')?.details || 'Model V4 Dedicated Paid Account',
          customVoicesCount: 0,
        },
      };
    } else {
      this.paidKey = null;
    }
  }

  public updateKeyAccount(keyIdentifier: number | 'paid', email: string, details?: string) {
    const cleanEmail = email ? email.trim() : '';
    const cleanDetails = details ? details.trim() : '';
    this.accountDetailsMap.set(String(keyIdentifier), { email: cleanEmail, details: cleanDetails });

    if ((keyIdentifier === 'paid' || keyIdentifier === 0) && this.paidKey) {
      this.paidKey.item.accountEmail = cleanEmail;
      if (cleanDetails) this.paidKey.item.accountDetails = cleanDetails;
    }
  }

  public setAdminKey(keyIndex: number | 'paid' | string, adminKey: string, creditsData?: any) {
    const cleanAdminKey = adminKey ? adminKey.trim() : '';
    if (!cleanAdminKey) return;
    const isPaid = keyIndex === 'paid' || keyIndex === 0 || keyIndex === '0';
    if (!isPaid) return;

    this.adminKeysMap.set(0, { rawKey: cleanAdminKey, cachedCredits: creditsData });
    this.adminKeysMap.set('paid', { rawKey: cleanAdminKey, cachedCredits: creditsData });

    if (this.paidKey) {
      this.paidKey.item.adminKeyMasked = this.maskKey(cleanAdminKey);
      if (creditsData) this.paidKey.item.cachedCredits = creditsData;
    }
  }

  public getAdminKey(keyIndex: number | 'paid' | string): string | null {
    const isPaid = keyIndex === 'paid' || keyIndex === 0 || keyIndex === '0';
    if (!isPaid) return null;
    const found = this.adminKeysMap.get(0) || this.adminKeysMap.get('paid');
    if (found?.rawKey) return found.rawKey;
    return (
      process.env.CARTESIA_PAID_ADMIN_API_KEY?.trim() ||
      process.env.CARTESIA_PAID_ADMIN_KEY?.trim() ||
      process.env.CARTESIA_ADMIN_KEY_PAID?.trim() ||
      process.env.CARTESIA_ADMIN_API_KEY?.trim() ||
      process.env.CARTESIA_ADMIN_KEY?.trim() ||
      null
    );
  }

  public setKeyVoiceCount(keyIdentifier: number | 'paid', count: number) {
    if ((keyIdentifier === 'paid' || keyIdentifier === 0) && this.paidKey) {
      this.paidKey.item.customVoicesCount = Math.max(0, count);
    }
  }

  public async refreshVoiceCounts(): Promise<Record<string, number>> {
    const results: Record<string, number> = {};
    if (this.paidKey) {
      try {
        const res = await fetch('https://api.cartesia.ai/voices', {
          headers: {
            'X-API-Key': this.paidKey.rawKey,
            'Cartesia-Version': '2024-06-10',
          },
        });
        if (res.ok) {
          const list: any[] = await res.json();
          const customVoices = list
            .filter((v) => v && v.id && (v.is_public === false || (v.owner_id && v.owner_id !== 'org_3AOx6OD02K1e7Z1Pb43IpkjuszN')))
            .map((v) => ({
              id: v.id,
              name: `💎 ${v.name || 'Cloned Voice'}`,
              description: v.description || 'Cartesia V4 Paid Cloned Character',
              speed: '1.0x',
              emotion: 'neutral',
              createdAt: v.created_at || 'Paid Cloned',
              isCloned: true,
              isPaidCloned: true,
              isV4: true,
            }));
          this.keyVoicesMap.set('paid', customVoices);
          this.paidKey.item.customVoicesCount = customVoices.length;
          results['paid'] = customVoices.length;
        }
      } catch (pErr) {
        console.warn('[CartesiaPaidKey] Voice count check error for Paid Key:', pErr);
      }
    }
    return results;
  }

  public getVoicesForKey(index: number | 'paid'): any[] {
    if (index === 'paid' || index === 0) {
      return this.keyVoicesMap.get('paid') || [];
    }
    return [];
  }

  public getAllCustomVoices(): any[] {
    return this.keyVoicesMap.get('paid') || [];
  }

  public getKeys(): Array<{ rawKey: string; item: KeyPoolItem }> {
    return [];
  }

  public getKeyForVoiceId(_voiceId: string): null {
    return null;
  }

  public async findKeyForVoiceIdLive(_voiceId: string, isV4Only: boolean = false): Promise<{ rawKey: string; keyIndex: 'paid'; voice?: any } | null> {
    if (!isV4Only || !this.paidKey?.rawKey) return null;
    return { rawKey: this.paidKey.rawKey, keyIndex: 'paid' };
  }

  public getStatusPayload() {
    return {
      totalKeys: 0,
      activeKeyIndex: 0,
      totalCharsUsed: 0,
      totalCapacity: 0,
      remainingChars: 0,
      hasPaidKey: Boolean(this.paidKey),
      paidKey: this.paidKey ? { ...this.paidKey.item } : null,
      keys: [] as KeyPoolItem[],
    };
  }
}

export const cartesiaRotator = new CartesiaKeyRotator();
