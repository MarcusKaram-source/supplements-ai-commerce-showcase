import crypto from 'node:crypto';
import { prisma } from '../../db/prisma.js';
import { NotFoundError } from '../../utils/errors.js';
import type {
  CreateJntShipmentInput,
  IJntExpressAdapter,
  JntShipmentResult,
  RescheduleJntDeliveryInput,
  RescheduleJntDeliveryResult,
} from '../interfaces/jntExpress.interface.js';

export class MockJntExpressAdapter implements IJntExpressAdapter {
  async createShipment(input: CreateJntShipmentInput): Promise<JntShipmentResult> {
    const trackingNo =
      input.trackingNoOverride ??
      `JNT-EG-${Math.floor(7000000 + crypto.randomInt(100000, 999999))}`;

    const shipment = await prisma.shipment.create({
      data: {
        orderId: input.orderId,
        carrier: 'J&T Express',
        trackingNo,
        status: 'CREATED',
        codAmountEgp: input.codAmountEgp,
        events: {
          create: {
            eventCode: 'CREATED',
            description: `Waybill created for ${input.city} (${input.recipientName})`,
            rawPayload: {
              mock: true,
              recipientPhone: input.recipientPhone,
              address: input.address,
            },
          },
        },
      },
    });

    await prisma.order.update({
      where: { id: input.orderId },
      data: { status: 'SHIPPED' },
    });

    return {
      shipmentId: shipment.id,
      trackingNo: shipment.trackingNo,
      status: shipment.status,
      codAmountEgp: Number(shipment.codAmountEgp),
    };
  }

  async rescheduleDelivery(
    input: RescheduleJntDeliveryInput,
  ): Promise<RescheduleJntDeliveryResult> {
    const existing = await prisma.shipment.findUnique({
      where: { trackingNo: input.trackingNo },
      include: { order: true },
    });

    if (!existing) {
      throw new NotFoundError(`Shipment "${input.trackingNo}" not found`);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const shipment = await tx.shipment.update({
        where: { id: existing.id },
        data: {
          status: 'RESCHEDULED',
          rescheduledWindow: input.preferredWindow,
          rescueAttempts: { increment: 1 },
        },
      });

      await tx.shipmentEvent.create({
        data: {
          shipmentId: existing.id,
          eventCode: 'RESCHEDULED',
          description: `Rescheduled via AI rescue: ${input.preferredWindow}`,
          rawPayload: {
            mock: true,
            preferredWindow: input.preferredWindow,
            updatedAddress: input.updatedAddress ?? null,
          },
        },
      });

      await tx.order.update({
        where: { id: existing.orderId },
        data: { status: 'RESCHEDULED', wasCodRescued: true },
      });

      if (input.updatedAddress) {
        await tx.customer.update({
          where: { id: existing.order.customerId },
          data: { address: input.updatedAddress },
        });
      }

      return shipment;
    });

    return {
      shipmentId: updated.id,
      orderId: updated.orderId,
      trackingNo: updated.trackingNo,
      status: updated.status,
      rescheduledWindow: input.preferredWindow,
      rescueAttempts: updated.rescueAttempts,
    };
  }
}
