import { env } from './env.js';
import { ChatwootHttpAdapter } from '../adapters/real/chatwootHttp.adapter.js';
import { MockAiEngineAdapter } from '../adapters/mock/mockAiEngine.adapter.js';
import { MockEasyOrdersAdapter } from '../adapters/mock/mockEasyOrders.adapter.js';
import { MockGoogleAdsAdapter } from '../adapters/mock/mockGoogleAds.adapter.js';
import { MockJntExpressAdapter } from '../adapters/mock/mockJntExpress.adapter.js';
import { MockVoiceTranscriberAdapter } from '../adapters/mock/mockVoiceTranscriber.adapter.js';
import type {
  IAiEngineAdapter,
  IChatwootAdapter,
  IEasyOrdersAdapter,
  IGoogleAdsAdapter,
  IJntExpressAdapter,
  IVoiceTranscriberAdapter,
} from '../adapters/interfaces/index.js';
import { NotImplementedInCurrentPhaseError } from '../utils/errors.js';

export interface AppContainer {
  chatwoot: IChatwootAdapter;
  easyOrders: IEasyOrdersAdapter;
  jntExpress: IJntExpressAdapter;
  googleAds: IGoogleAdsAdapter;
  aiEngine: IAiEngineAdapter;
  voiceTranscriber: IVoiceTranscriberAdapter;
}

class UnconfiguredLiveAdapterError extends NotImplementedInCurrentPhaseError {
  constructor(adapterName: string) {
    super(`Live adapter ${adapterName}`);
  }
}

export function createContainer(): AppContainer {
  const chatwoot: IChatwootAdapter = new ChatwootHttpAdapter();

  const useMockEasyOrders = env.APP_MODE === 'demo' || env.EASYORDERS_MODE === 'mock';
  const useMockJnt = env.APP_MODE === 'demo' || env.JNT_MODE === 'mock';
  const useMockGoogleAds = env.APP_MODE === 'demo' || env.GOOGLE_ADS_MODE === 'mock';
  const useMockAi = env.APP_MODE === 'demo' || env.DEMO_FALLBACK_MODE;
  const useMockVoice = env.APP_MODE === 'demo' || env.DEMO_FALLBACK_MODE;

  const easyOrders: IEasyOrdersAdapter = useMockEasyOrders
    ? new MockEasyOrdersAdapter()
    : {
        createOrderDraft: async () => {
          throw new UnconfiguredLiveAdapterError('EasyOrdersLiveAdapter');
        },
      };

  const jntExpress: IJntExpressAdapter = useMockJnt
    ? new MockJntExpressAdapter()
    : {
        createShipment: async () => {
          throw new UnconfiguredLiveAdapterError('JntExpressLiveAdapter');
        },
        rescheduleDelivery: async () => {
          throw new UnconfiguredLiveAdapterError('JntExpressLiveAdapter');
        },
      };

  const googleAds: IGoogleAdsAdapter = useMockGoogleAds
    ? new MockGoogleAdsAdapter()
    : {
        uploadOfflineConversion: async () => {
          throw new UnconfiguredLiveAdapterError('GoogleAdsLiveAdapter');
        },
      };

  const aiEngine: IAiEngineAdapter = useMockAi
    ? new MockAiEngineAdapter(easyOrders, jntExpress)
    : {
        handleTurn: async () => {
          throw new UnconfiguredLiveAdapterError('LiveAiEngineAdapter');
        },
      };

  const voiceTranscriber: IVoiceTranscriberAdapter = useMockVoice
    ? new MockVoiceTranscriberAdapter(1200)
    : {
        transcribe: async () => {
          throw new UnconfiguredLiveAdapterError('LiveVoiceTranscriberAdapter');
        },
      };

  return {
    chatwoot,
    easyOrders,
    jntExpress,
    googleAds,
    aiEngine,
    voiceTranscriber,
  };
}
