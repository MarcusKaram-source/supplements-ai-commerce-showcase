import type { ShipmentStatus } from '@prisma/client';

export interface CreateJntShipmentInput {
  orderId: string;
  trackingNoOverride?: string;
  codAmountEgp: number;
  recipientName: string;
  recipientPhone: string;
  city: string;
  address: string;
}

export interface JntShipmentResult {
  shipmentId: string;
  trackingNo: string;
  status: ShipmentStatus;
  codAmountEgp: number;
}

export interface RescheduleJntDeliveryInput {
  trackingNo: string;
  preferredWindow: string;
  updatedAddress?: string;
}

export interface RescheduleJntDeliveryResult {
  shipmentId: string;
  orderId: string;
  trackingNo: string;
  status: ShipmentStatus;
  rescheduledWindow: string;
  rescueAttempts: number;
}

export interface IJntExpressAdapter {
  createShipment(input: CreateJntShipmentInput): Promise<JntShipmentResult>;
  rescheduleDelivery(
    input: RescheduleJntDeliveryInput,
  ): Promise<RescheduleJntDeliveryResult>;
}
