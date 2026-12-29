import type { GoogleAdsLogStatus } from '@prisma/client';

export interface UploadOfflineConversionInput {
  orderId: string;
  customerId: string;
  gclid: string;
  orderValueEgp: number;
  currency: 'EGP';
  conversionName?: string;
  conversionTime: Date;
}

export interface UploadOfflineConversionResult {
  status: GoogleAdsLogStatus;
  logId: string;
  responsePayload: Record<string, unknown>;
}

export interface IGoogleAdsAdapter {
  uploadOfflineConversion(
    input: UploadOfflineConversionInput,
  ): Promise<UploadOfflineConversionResult>;
}
