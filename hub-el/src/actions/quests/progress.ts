"use server";

export async function updateTaskProgressAction(
  userId?: string,
  taskType: string = "",
  amount: number = 1
) {
  void userId;
  void taskType;
  void amount;
  return {
    success: false as const,
    code: "SERVER_MANAGED_ONLY" as const,
    error: "Tiến độ nhiệm vụ được cập nhật tự động trên máy chủ.",
  };
}
