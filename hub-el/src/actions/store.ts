// src/actions/store.ts
"use server";
import { auth } from "@/lib/auth";
import {
  checkMoMoPaymentStatusService,
  createMoMoPaymentService,
  exchangeResourcesService,
} from "@/services/store.service";

export async function exchangeResources(type: string) {
  try {
    const session = await auth();
    if (!session?.user?.id) return { success: false, message: "Chưa đăng nhập" };
    const res = await exchangeResourcesService(session.user.id, type);
    if (!res.success) {
      return { success: false, message: res.error || "Giao dịch thất bại" };
    }
    return {
      success: true,
      message: res.message || "Giao dịch thành công!",
      data: res.data,
    };
  } catch {
    return { success: false, message: "Lỗi hệ thống" };
  }
}

export async function createMoMoPaymentAction(data: {
  type: "VIP" | "COIN";
  amount: number;
  name?: string;
}) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return { success: false, message: "Chưa đăng nhập" };
    }

    const res = await createMoMoPaymentService(session.user.id, {
      type: data.type,
      amount: data.amount,
      name: data.name,
    });

    if (!res.success) {
      return {
        success: false,
        message: res.error || "Không thể tạo liên kết thanh toán MoMo.",
      };
    }

    return {
      success: true,
      data: res.data,
    };
  } catch {
    return { success: false, message: "Lỗi hệ thống khi tạo thanh toán" };
  }
}

export async function checkMoMoPaymentStatusAction(orderId: string) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return { success: false, fulfilledNow: false, message: "Chưa đăng nhập" };
    }

    const res = await checkMoMoPaymentStatusService(orderId, session.user.id);
    if (!res.success) {
      return {
        success: false,
        fulfilledNow: false,
        message: res.error || "Không thể xác nhận thanh toán MoMo.",
        data: res.data,
      };
    }

    return {
      success: true,
      fulfilledNow: Boolean(res.fulfilledNow),
      message: res.message || "Kiểm tra trạng thái thanh toán thành công.",
      data: res.data,
    };
  } catch {
    return {
      success: false,
      fulfilledNow: false,
      message: "Lỗi hệ thống khi đối soát thanh toán",
    };
  }
}
