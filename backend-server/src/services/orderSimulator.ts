import type { OrderStatus } from "@twiggy/shared";
import { logger } from "../lib/logger.js";
import type { TwiggyStore } from "../repositories/types.js";

const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  placed: "confirmed",
  confirmed: "preparing",
  preparing: "out_for_delivery",
  out_for_delivery: "delivered",
};

/**
 * Periodically advances active orders through the delivery lifecycle.
 */
export class OrderSimulator {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly store: TwiggyStore,
    private readonly stepIntervalMs = 15_000,
    private readonly nowFn: () => Date = () => new Date()
  ) {}

  start(pollIntervalMs = 5_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick().catch((err) => {
        logger.error("order_simulator_tick_failed", { error: err });
      });
    }, pollIntervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<number> {
    const now = this.nowFn();
    const active = await this.store.listActiveOrders();
    let advanced = 0;

    for (const order of active) {
      const next = NEXT_STATUS[order.status];
      if (!next) continue;
      if (now.getTime() - order.updatedAt.getTime() >= this.stepIntervalMs) {
        await this.store.updateOrderStatus(order.id, next, now);
        advanced += 1;
      }
    }

    return advanced;
  }
}
