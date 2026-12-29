import { prisma } from '../../db/prisma.js';
import type {
  IGoogleAdsAdapter,
  UploadOfflineConversionInput,
  UploadOfflineConversionResult,
} from '../interfaces/googleAds.interface.js';

export class MockGoogleAdsAdapter implements IGoogleAdsAdapter {
  async uploadOfflineConversion(
    input: UploadOfflineConversionInput,
  ): Promise<UploadOfflineConversionResult> {
    const responsePayload: Record<string, unknown> = {
      mock: true,
      accepted: true,
      gclid: input.gclid,
      valueEgp: input.orderValueEgp,
      currency: input.currency,
      conversionTime: input.conversionTime.toISOString(),
    };

    const log = await prisma.googleAdsConversionLog.create({
      data: {
        orderId: input.orderId,
        customerId: input.customerId,
        gclid: input.gclid,
        conversionName: input.conversionName ?? 'COD_Cash_Collected',
        valueEgp: input.orderValueEgp,
        currency: input.currency,
        status: 'MOCK_SENT',
        responsePayload: responsePayload as object,
        sentAt: input.conversionTime,
      },
    });

    return {
      status: log.status,
      logId: log.id,
      responsePayload,
    };
  }
}
