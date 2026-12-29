import { useEffect, useRef, useState } from 'react';
import {
  type AdsConversionFlashedEvent,
  type CustomerUpdatedEvent,
  type KpiUpdatedEvent,
  type SseConnectionState,
  isRecord,
  toNumber,
  toOptionalPositiveInt,
} from '../types';

export interface LiveSseCallbacks {
  onKpiUpdated?: (event: KpiUpdatedEvent) => void;
  onCustomerUpdated?: (event: CustomerUpdatedEvent) => void;
  onAdsConversionFlashed?: (event: AdsConversionFlashedEvent) => void;
}

export interface LiveSseState {
  connectionState: SseConnectionState;
  flashBanner: AdsConversionFlashedEvent | null;
  roasPulseActive: boolean;
  kpiHighlight: 'refill' | 'rescue' | 'ads' | 'reset' | null;
  dismissFlash: () => void;
}

function parseKpiUpdated(raw: string): KpiUpdatedEvent | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const highlight = parsed.highlightType;
    const highlightType =
      highlight === 'refill' || highlight === 'rescue' || highlight === 'ads' || highlight === 'reset'
        ? highlight
        : undefined;

    return {
      autoRefillRevenueEgp: toNumber(parsed.autoRefillRevenueEgp),
      jntReturnsRescuedCount: Math.trunc(toNumber(parsed.jntReturnsRescuedCount)),
      googleAdsSyncedCount: Math.trunc(toNumber(parsed.googleAdsSyncedCount)),
      googleAdsSyncedRevenueEgp: toNumber(parsed.googleAdsSyncedRevenueEgp),
      ...(parsed.deltaRevenue !== undefined ? { deltaRevenue: toNumber(parsed.deltaRevenue) } : {}),
      ...(highlightType !== undefined ? { highlightType } : {}),
    };
  } catch {
    return null;
  }
}

function parseCustomerUpdated(raw: string): CustomerUpdatedEvent | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const conversationId = toOptionalPositiveInt(parsed.chatwootConversationId);
    const reason = typeof parsed.reason === 'string' ? parsed.reason : 'updated';
    return {
      chatwootConversationId: conversationId,
      reason,
    };
  } catch {
    return null;
  }
}

function parseAdsConversionFlashed(raw: string): AdsConversionFlashedEvent | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const orderId = typeof parsed.orderId === 'string' ? parsed.orderId : '';
    const gclid = typeof parsed.gclid === 'string' ? parsed.gclid : '';
    const message =
      typeof parsed.message === 'string'
        ? parsed.message
        : 'Offline Conversion Sent (Cash Collected)';
    return {
      orderId,
      valueEgp: toNumber(parsed.valueEgp),
      gclid,
      message,
    };
  } catch {
    return null;
  }
}

export function useLiveSse(apiBaseUrl: string, callbacks: LiveSseCallbacks): LiveSseState {
  const [connectionState, setConnectionState] = useState<SseConnectionState>('connecting');
  const [flashBanner, setFlashBanner] = useState<AdsConversionFlashedEvent | null>(null);
  const [roasPulseActive, setRoasPulseActive] = useState(false);
  const [kpiHighlight, setKpiHighlight] = useState<'refill' | 'rescue' | 'ads' | 'reset' | null>(null);

  const callbacksRef = useRef<LiveSseCallbacks>(callbacks);
  callbacksRef.current = callbacks;

  const flashTimerRef = useRef<number | null>(null);
  const pulseTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const dismissFlash = (): void => {
    setFlashBanner(null);
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (typeof EventSource === 'undefined') {
      setConnectionState('disconnected');
      return;
    }

    let isDisposed = false;
    let hasConnectedOnce = false;
    const streamUrl = `${apiBaseUrl}/api/dashboard/stream`;
    const source = new EventSource(streamUrl);

    setConnectionState('connecting');

    source.onopen = (): void => {
      if (isDisposed) return;
      hasConnectedOnce = true;
      setConnectionState('connected');
    };

    source.onerror = (): void => {
      if (isDisposed) return;
      if (source.readyState === EventSource.CLOSED) {
        setConnectionState('disconnected');
      } else {
        setConnectionState(hasConnectedOnce ? 'reconnecting' : 'disconnected');
      }
    };

    const handleKpiUpdated = (event: MessageEvent<string>): void => {
      const payload = parseKpiUpdated(event.data);
      if (!payload) return;

      if (payload.highlightType && payload.highlightType !== 'reset') {
        setKpiHighlight(payload.highlightType);
        if (highlightTimerRef.current !== null) {
          window.clearTimeout(highlightTimerRef.current);
        }
        highlightTimerRef.current = window.setTimeout(() => {
          setKpiHighlight(null);
          highlightTimerRef.current = null;
        }, 3200);
      } else if (payload.highlightType === 'reset') {
        setKpiHighlight(null);
        setFlashBanner(null);
        setRoasPulseActive(false);
      }

      callbacksRef.current.onKpiUpdated?.(payload);
    };

    const handleCustomerUpdated = (event: MessageEvent<string>): void => {
      const payload = parseCustomerUpdated(event.data);
      if (!payload) return;
      callbacksRef.current.onCustomerUpdated?.(payload);
    };

    const handleAdsFlashed = (event: MessageEvent<string>): void => {
      const payload = parseAdsConversionFlashed(event.data);
      if (!payload) return;

      setFlashBanner(payload);
      setRoasPulseActive(true);

      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
      }
      pulseTimerRef.current = window.setTimeout(() => {
        setRoasPulseActive(false);
        pulseTimerRef.current = null;
      }, 2800);

      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
      flashTimerRef.current = window.setTimeout(() => {
        setFlashBanner(null);
        flashTimerRef.current = null;
      }, 9000);

      callbacksRef.current.onAdsConversionFlashed?.(payload);
    };

    source.addEventListener('kpi_updated', handleKpiUpdated as EventListener);
    source.addEventListener('customer_updated', handleCustomerUpdated as EventListener);
    source.addEventListener('ads_conversion_flashed', handleAdsFlashed as EventListener);

    return () => {
      isDisposed = true;
      source.removeEventListener('kpi_updated', handleKpiUpdated as EventListener);
      source.removeEventListener('customer_updated', handleCustomerUpdated as EventListener);
      source.removeEventListener('ads_conversion_flashed', handleAdsFlashed as EventListener);
      source.close();

      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
      if (pulseTimerRef.current !== null) window.clearTimeout(pulseTimerRef.current);
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    };
  }, [apiBaseUrl]);

  return {
    connectionState,
    flashBanner,
    roasPulseActive,
    kpiHighlight,
    dismissFlash,
  };
}
