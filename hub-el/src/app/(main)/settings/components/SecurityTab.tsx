"use client";

import React, { useState, useEffect } from 'react';
import { useSession, signOut } from 'next-auth/react';
import { Key, Trash2, Mail, Loader2, Check } from 'lucide-react';
import { getSecurityInfoAction, sendOtpAction, verifyOtpAction, changePasswordAction, resetPasswordAction, deleteAccountAction } from '@/actions/user/security';
import { RollingActionButton } from '../../dashboard/LucianPrimitives';

export default function SecurityTab({ showNotification }: { showNotification: (msg: string, type: 'success' | 'error') => void }) {
  const { data: session } = useSession();
  
  const [isSaving, setIsSending] = useState(false);
  const [isDataLoaded, setIsDataLoaded] = useState(false);

  const [securityInfo, setSecurityInfo] = useState({ isOAuth: false, email: "" });
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");
  
  const [forgotPassMode, setForgotPassMode] = useState(false);
  const [otpCountdown, setOtpCountdown] = useState(0);
  const [isOtpVerified, setIsOtpVerified] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteOtpCode, setDeleteOtpCode] = useState("");
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  useEffect(() => {
    const loadData = async () => {
        const userId = session?.user?.id as string; 
        if (userId && !isDataLoaded) {
            const secRes = await getSecurityInfoAction(userId);
            if (secRes.success && secRes.data) {
                setSecurityInfo(secRes.data);
                setIsDataLoaded(true);
            }
        }
    };
    loadData();
  }, [session?.user?.id, isDataLoaded]);

  useEffect(() => {
    let timer: any;
    if (otpCountdown > 0) timer = setInterval(() => setOtpCountdown(prev => prev - 1), 1000);
    return () => clearInterval(timer);
  }, [otpCountdown]);

  const handleSendOtp = async (purpose: "security" | "delete_account" = "security") => {
      setIsSending(true);
      const res = await sendOtpAction(securityInfo.email, purpose);
      if (res.success) { 
          showNotification(res.message || "Gửi mã thành công", "success"); 
          setOtpCountdown(60); 
      } else { 
          showNotification(res.error || "Lỗi gửi mã", "error"); 
      }
      setIsSending(false);
  };

  const handleVerifyOtp = async () => {
      if(!otpCode) return showNotification("Vui lòng nhập mã OTP!", "error");
      setIsSending(true);
      const res = await verifyOtpAction(securityInfo.email, otpCode);
      if (res.success) {
          setIsOtpVerified(true);
          showNotification("Mã hợp lệ! Hãy nhập thôngume tin mới.", "success");
      } else {
          showNotification(res.error || "Mã sai", "error");
      }
      setIsSending(false);
  };

  const handleUpdatePassword = async () => {
      const userId = session?.user?.id as string;
      if (!userId) return showNotification("Lỗi phiên đăng nhập", "error");
      if (newPassword !== confirmPassword) return showNotification("Mật khẩu mới không khớp!", "error");
      if (newPassword.length < 8) return showNotification("Mật khẩu phải dài ít nhất 8 ký tự.", "error");
      
      setIsSending(true);
      let res;
      if (forgotPassMode) {
          res = await resetPasswordAction(securityInfo.email, otpCode, newPassword);
      } else {
          res = await changePasswordAction(userId, oldPassword, newPassword);
      }

      if (res.success) {
          showNotification(res.message || "Cập nhật thành công. Vui lòng đăng nhập lại.", "success");
          setOldPassword(""); setNewPassword(""); setConfirmPassword(""); setOtpCode(""); 
          setForgotPassMode(false); setIsOtpVerified(false);
          setTimeout(() => signOut({ callbackUrl: '/login' }), 2000); 
      } else {
          showNotification(res.error || "Lỗi", "error");
      }
      setIsSending(false);
  };

  const handleConfirmDeleteAccount = async () => {
      const userId = session?.user?.id as string;
      if (!userId) return showNotification("Lỗi phiên đăng nhập", "error");

      if (!securityInfo.isOAuth && !deletePassword) {
          return showNotification("Vui lòng nhập mật khẩu để xác nhận xóa tài khoản.", "error");
      }
      if (securityInfo.isOAuth && !deleteOtpCode.trim()) {
          return showNotification("Vui lòng nhập mã OTP gửi qua Email.", "error");
      }

      setIsDeletingAccount(true);
      try {
          const res = await deleteAccountAction(
              userId,
              securityInfo.isOAuth
                  ? { otpCode: deleteOtpCode.trim() }
                  : { password: deletePassword }
          );
          if (res.success) {
              setShowDeleteModal(false);
              setDeletePassword("");
              setDeleteOtpCode("");
              showNotification(res.message || "Tài khoản của bạn đã được xóa vĩnh viễn.", "success");
              setTimeout(() => signOut({ callbackUrl: '/login' }), 1500);
          } else {
              showNotification(res.error || "Không thể xóa tài khoản.", "error");
          }
      } catch {
          showNotification("Lỗi hệ thống khi xóa tài khoản.", "error");
      } finally {
          setIsDeletingAccount(false);
      }
  };

  if (!isDataLoaded) return <div className="p-10 flex justify-center"><Loader2 className="animate-spin text-cyan-500 w-8 h-8"/></div>;

  return (
    <div className="animate-in fade-in flex flex-col gap-10 max-w-4xl">
        <div>
          <h2 className="text-xl font-black mb-1 flex items-center gap-2"><Key className="w-5 h-5 text-cyan-500"/> Đổi mật khẩu</h2>
          
          {securityInfo.isOAuth ? (
              <div className="p-4 mt-4 bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800/50 rounded-xl text-orange-700 dark:text-orange-400 text-sm font-medium">
                  Tài khoản của bạn được liên kết qua Google/Github. Bạn không thể đổi mật khẩu tại đây.
              </div>
          ) : (
              <>
                <p className="text-sm text-slate-500 mb-6">Đảm bảo mật khẩu của bạn dài ít nhất 8 ký tự.</p>
                <div className="flex flex-col gap-4 max-w-md">
                    {!forgotPassMode ? (
                      <>
                        <div className="flex flex-col gap-1.5">
                          <input type="password" value={oldPassword} onChange={e => setOldPassword(e.target.value)} placeholder="Mật khẩu hiện tại" className="px-4 py-3 rounded-xl bg-white/50 dark:bg-[#0f172a]/50 border border-slate-200 dark:border-slate-700 outline-none focus:border-cyan-500 transition-colors" />
                          <button onClick={() => { setForgotPassMode(true); setIsOtpVerified(false); }} className="text-xs text-cyan-600 dark:text-cyan-400 hover:underline text-right font-bold w-fit ml-auto mt-1">Quên mật khẩu?</button>
                        </div>
                        <input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="Mật khẩu mới" className="px-4 py-3 rounded-xl bg-white/50 dark:bg-[#0f172a]/50 border border-slate-200 dark:border-slate-700 outline-none focus:border-cyan-500 transition-colors" />
                        <input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Xác nhận mật khẩu mới" className="px-4 py-3 rounded-xl bg-white/50 dark:bg-[#0f172a]/50 border border-slate-200 dark:border-slate-700 outline-none focus:border-cyan-500 transition-colors" />
                        <RollingActionButton
                          label={isSaving ? "Đang cập nhật..." : "Cập nhật mật khẩu"}
                          onClick={() => { if (!isSaving) handleUpdatePassword(); }}
                          className="mt-2 w-fit"
                        />
                      </>
                    ) : (
                      <div className="animate-in fade-in slide-in-from-left-4 flex flex-col gap-4">
                          <div className="flex gap-2">
                              <input type="text" disabled value={securityInfo.email} className="flex-1 px-4 py-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500" />
                              <button onClick={() => handleSendOtp("security")} disabled={otpCountdown > 0 || isSaving} className="px-4 py-3 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 rounded-xl font-bold text-sm shrink-0 disabled:opacity-50">
                                  {otpCountdown > 0 ? `Chờ ${otpCountdown}s` : 'Gửi mã'}
                              </button>
                          </div>
                          <div className="flex gap-2">
                              <input type="text" disabled={isOtpVerified} placeholder="Nhập mã xác thực (6 số)" value={otpCode} onChange={e => setOtpCode(e.target.value)} className="flex-1 px-4 py-3 rounded-xl bg-white/50 dark:bg-[#0f172a]/50 border border-slate-200 dark:border-slate-700 outline-none focus:border-cyan-500 transition-colors disabled:opacity-60" />
                              {!isOtpVerified && (
                                  <button onClick={handleVerifyOtp} disabled={isSaving || !otpCode} className="px-6 py-3 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 hover:bg-blue-200 dark:hover:bg-blue-800/50 rounded-xl font-bold text-sm shrink-0 transition-colors">Xác nhận</button>
                              )}
                          </div>
                          {isOtpVerified && (
                              <div className="animate-in fade-in slide-in-from-top-2 flex flex-col gap-4">
                                  <input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="Mật khẩu mới" className="px-4 py-3 rounded-xl bg-white/50 dark:bg-[#0f172a]/50 border border-slate-200 dark:border-slate-700 outline-none focus:border-cyan-500 transition-colors" />
                                  <input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Xác nhận mật khẩu mới" className="px-4 py-3 rounded-xl bg-white/50 dark:bg-[#0f172a]/50 border border-slate-200 dark:border-slate-700 outline-none focus:border-cyan-500 transition-colors" />
                                  <button disabled={isSaving} onClick={handleUpdatePassword} className="cursor-pointer py-3 bg-cyan-600 hover:bg-cyan-700 text-white rounded-xl font-bold flex justify-center items-center gap-2 shadow-md">
                                      {isSaving ? <Loader2 className="w-5 h-5 animate-spin"/> : <Check size={18} />}
                                      Đặt lại mật khẩu
                                  </button>
                              </div>
                          )}
                          {!isOtpVerified && (
                              <button onClick={() => { setForgotPassMode(false); setIsOtpVerified(false); }} className="py-3 bg-transparent border border-slate-300 dark:border-slate-700 rounded-xl font-bold hover:bg-slate-50 dark:hover:bg-slate-800 mt-2">Hủy</button>
                          )}
                      </div>
                    )}
                </div>
              </>
          )}
        </div>

        <div className="pt-8 border-t border-slate-200 dark:border-slate-800">
          <h2 className="text-xl font-black mb-1 flex items-center gap-2"><Mail className="w-5 h-5 text-cyan-500"/> Email đăng ký</h2>
          <div className="flex flex-col gap-3 mt-4 max-w-md">
            <input type="email" disabled value={securityInfo.email} className="w-full px-4 py-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 cursor-not-allowed" />
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tính năng tự đổi email hiện chưa được hỗ trợ. Để đổi email đăng ký, vui lòng liên hệ ban quản trị để xác minh danh tính.
            </p>
          </div>
        </div>

        <div className="pt-8 border-t border-slate-200 dark:border-slate-800">
          <h2 className="text-xl font-semibold text-red-800/80 dark:text-red-400/80 mb-1 flex items-center gap-2"><Trash2 className="w-5 h-5"/> Vùng nguy hiểm</h2>
          <p className="text-sm text-slate-500 mb-4">Sau khi xóa, mọi dữ liệu học tập, thẻ Wiki và bạn bè sẽ biến mất vĩnh viễn.</p>
          <button
              type="button"
              onClick={() => {
                  setDeletePassword("");
                  setDeleteOtpCode("");
                  setShowDeleteModal(true);
              }}
              className="px-6 py-3 bg-transparent text-red-700/80 dark:text-red-400/80 font-semibold rounded-xl transition-colors border border-red-700/50 dark:border-red-400/50 hover:bg-red-50 dark:hover:bg-red-900/20"
          >
              Xóa tài khoản vĩnh viễn
          </button>
        </div>

        {showDeleteModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0f172a] border border-red-300 dark:border-red-800/60 p-6 shadow-2xl">
              <h3 className="text-lg font-bold text-red-700 dark:text-red-400 flex items-center gap-2 mb-2">
                <Trash2 className="w-5 h-5" /> Xác nhận xóa tài khoản vĩnh viễn
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 mb-4">
                Hành động này không thể hoàn tác. Toàn bộ tiến trình học tập, XP, thẻ Wiki và dữ liệu cá nhân sẽ bị xóa.
              </p>

              {!securityInfo.isOAuth ? (
                <div className="mb-5">
                  <label className="block text-xs font-semibold text-slate-500 mb-1.5">
                    Nhập mật khẩu hiện tại để xác nhận
                  </label>
                  <input
                    type="password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    placeholder="Mật khẩu hiện tại"
                    disabled={isDeletingAccount}
                    className="w-full px-4 py-3 rounded-xl bg-white/50 dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 outline-none focus:border-red-500 transition-colors"
                  />
                </div>
              ) : (
                <div className="mb-5 flex flex-col gap-3">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      disabled
                      value={securityInfo.email}
                      className="flex-1 px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => handleSendOtp("delete_account")}
                      disabled={otpCountdown > 0 || isSaving || isDeletingAccount}
                      className="px-4 py-2.5 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 rounded-xl font-bold text-xs shrink-0 disabled:opacity-50"
                    >
                      {otpCountdown > 0 ? `Chờ ${otpCountdown}s` : 'Gửi mã OTP'}
                    </button>
                  </div>
                  <input
                    type="text"
                    value={deleteOtpCode}
                    onChange={(e) => setDeleteOtpCode(e.target.value)}
                    placeholder="Nhập mã OTP 6 số từ Email"
                    disabled={isDeletingAccount}
                    className="w-full px-4 py-3 rounded-xl bg-white/50 dark:bg-[#1e293b] border border-slate-200 dark:border-slate-700 outline-none focus:border-red-500 transition-colors"
                  />
                </div>
              )}

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  disabled={isDeletingAccount}
                  onClick={() => setShowDeleteModal(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={isDeletingAccount}
                  onClick={handleConfirmDeleteAccount}
                  className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold flex items-center gap-2 disabled:opacity-60"
                >
                  {isDeletingAccount && <Loader2 className="w-4 h-4 animate-spin" />}
                  Xóa vĩnh viễn
                </button>
              </div>
            </div>
          </div>
        )}
    </div>
  );
}