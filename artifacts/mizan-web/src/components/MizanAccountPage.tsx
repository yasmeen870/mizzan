import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import {
  ArrowRight,
  Bell,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  LogIn,
  LogOut,
  Pencil,
  ShieldCheck,
  UserRound,
  X,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zod4Resolver } from '@/lib/zod-resolver';
import { MizanAuthDialog, type AuthMode } from './MizanAuthDialog';
import type { Profile, ProfileUpdate } from '../MizanHome';
import './MizanAccountPage.css';

export type NotificationPrefs = {
  paymentReminders: boolean;
  salaryReminder: boolean;
  monthlySummary: boolean;
};

type MizanAccountPageProps = {
  mode: 'guest' | 'authenticated';
  loading: boolean;
  profile: Profile | null;
  profileSaving?: boolean;
  notificationPrefs: NotificationPrefs;
  onUpdateProfile?: (payload: ProfileUpdate) => Promise<boolean>;
  onChangePassword?: (newPassword: string) => Promise<{ ok: boolean; error?: string }>;
  onUpdateNotifications?: (prefs: NotificationPrefs) => Promise<boolean>;
  onSignOut: () => void;
  onOpenAuth: (mode: AuthMode) => void;
  onAuthSubmit?: (mode: AuthMode, username: string, password: string) => Promise<boolean>;
  onGoogleSignIn?: () => void;
  authPending?: boolean;
  authError?: string | null;
};

const profileEditSchema = z.object({
  displayName: z.string().trim().min(2, 'اكتب اسماً من حرفين على الأقل').max(40, 'الاسم طويل جداً'),
  email: z
    .string()
    .trim()
    .refine((value) => value === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), 'أدخل بريداً إلكترونياً صحيحاً'),
  salary: z.coerce.number().positive('أدخل راتباً صحيحاً أكبر من صفر'),
  salaryDay: z.coerce
    .number()
    .int('أدخل رقماً صحيحاً')
    .min(1, 'اليوم يجب أن يكون بين ١ و ٣١')
    .max(31, 'اليوم يجب أن يكون بين ١ و ٣١'),
});

const money = (value: number) =>
  new Intl.NumberFormat('ar-KW', { maximumFractionDigits: 3 }).format(value);

export function MizanAccountPage({
  mode,
  loading,
  profile,
  profileSaving = false,
  notificationPrefs,
  onUpdateProfile,
  onChangePassword,
  onUpdateNotifications,
  onSignOut,
  onOpenAuth,
  onAuthSubmit,
  onGoogleSignIn,
  authPending = false,
  authError = null,
}: MizanAccountPageProps) {
  const [, setLocation] = useLocation();
  const [editingProfile, setEditingProfile] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordPending, setPasswordPending] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [notifSaving, setNotifSaving] = useState(false);

  const displayName = profile?.displayName?.trim() || profile?.username?.trim() || 'مستخدم ميزان';
  const username = profile?.username?.trim() || '';
  const salaryValue = profile?.salary ?? 0;

  const profileForm = useForm<z.infer<typeof profileEditSchema>>({
    resolver: zod4Resolver(profileEditSchema),
    defaultValues: {
      displayName,
      email: profile?.email ?? '',
      salary: salaryValue > 0 ? salaryValue : 0,
      salaryDay: profile?.salaryDay ?? 25,
    },
  });

  const startEditingProfile = () => {
    profileForm.reset({
      displayName: profile?.displayName?.trim() || profile?.username?.trim() || '',
      email: profile?.email ?? '',
      salary: salaryValue > 0 ? salaryValue : 0,
      salaryDay: profile?.salaryDay ?? 25,
    });
    setEditingProfile(true);
  };

  const handleSaveProfile = profileForm.handleSubmit(async (values) => {
    if (!onUpdateProfile) return;
    const ok = await onUpdateProfile({
      displayName: values.displayName,
      email: values.email.trim() || null,
      salary: values.salary,
      salaryDay: values.salaryDay,
    });
    if (ok) {
      setEditingProfile(false);
    }
  });

  const handlePasswordSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setPasswordStatus(null);
    if (newPassword.length < 8) {
      setPasswordStatus({ kind: 'err', text: 'كلمة المرور يجب أن تكون ٨ أحرف على الأقل.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordStatus({ kind: 'err', text: 'كلمتا المرور غير متطابقتين.' });
      return;
    }
    if (!onChangePassword) return;
    setPasswordPending(true);
    try {
      const result = await onChangePassword(newPassword);
      if (result.ok) {
        setNewPassword('');
        setConfirmPassword('');
        setShowNewPassword(false);
        setShowConfirmPassword(false);
        setPasswordStatus({ kind: 'ok', text: 'تم تحديث كلمة المرور بنجاح.' });
      } else {
        setPasswordStatus({ kind: 'err', text: result.error ?? 'تعذر تحديث كلمة المرور. حاولي مرة أخرى.' });
      }
    } finally {
      setPasswordPending(false);
    }
  };

  const toggleNotif = async (key: keyof NotificationPrefs) => {
    if (!onUpdateNotifications || notifSaving) return;
    setNotifSaving(true);
    try {
      await onUpdateNotifications({
        ...notificationPrefs,
        [key]: !notificationPrefs[key],
      });
    } finally {
      setNotifSaving(false);
    }
  };

  const handleLogout = () => {
    onSignOut();
    setLocation('/');
  };

  const openAuth = (nextMode: AuthMode) => {
    setAuthMode(nextMode);
    onOpenAuth(nextMode);
  };

  return (
    <main className="mizan-acc" dir="rtl" lang="ar">
      <div className="mizan-acc-shell">
        <div className="mizan-topbar">
          <header className="mizan-header">
            <Link href="/" className="mizan-brand" style={{ textDecoration: 'none' }}>
              <img className="mizan-brand-logo" src={`${import.meta.env.BASE_URL}mizan-logo.png`} alt="" aria-hidden="true" />
              <span>ميزان</span>
            </Link>
            <div className="mizan-tools" aria-label="أدوات الحساب">
              {mode === 'authenticated' ? (
                <div className="mizan-account" data-testid="badge-account-header">
                  <span>{displayName.slice(0, 1)}</span>
                  <span className="mizan-account-label">{displayName}</span>
                </div>
              ) : (
                <button
                  className="mizan-account"
                  type="button"
                  onClick={() => openAuth('login')}
                  data-testid="button-account-login"
                >
                  <LogIn />
                  <span className="mizan-account-label">دخول</span>
                </button>
              )}
            </div>
          </header>
          <nav className="mizan-nav-capsule" aria-label="التنقل الرئيسي">
            <Link href="/" data-testid="link-nav-home">الرئيسية</Link>
            <Link href="/account" aria-current="page" data-testid="link-nav-account">حسابي</Link>
          </nav>
        </div>

        <Link href="/" className="mizan-acc-back" data-testid="link-back-home">
          <ArrowRight size={15} aria-hidden="true" />
          <span>العودة إلى الرئيسية</span>
        </Link>

        {loading ? (
          <section className="mizan-acc-guest" aria-busy="true">
            <LoaderCircle size={28} className="mizan-spin" aria-hidden="true" />
            <h1>جارٍ تحميل بيانات حسابك...</h1>
          </section>
        ) : mode !== 'authenticated' || !profile ? (
          <section className="mizan-acc-guest" data-testid="section-account-guest">
            <div className="mizan-acc-card-icon">
              <UserRound size={22} aria-hidden="true" />
            </div>
            <h1>حسابي في ميزان</h1>
            <p>
              سجّلي الدخول أو أنشئي حساباً جديداً لعرض بياناتك الشخصية، وتحديث راتبك الشهري، والتحكم في إعدادات الأمان والتنبيهات.
            </p>
            <div className="mizan-acc-guest-actions">
              <button
                type="button"
                className="mizan-acc-btn-primary"
                onClick={() => openAuth('login')}
                data-testid="button-guest-signin"
              >
                <LogIn size={16} aria-hidden="true" />
                <span>تسجيل الدخول</span>
              </button>
              <button
                type="button"
                className="mizan-acc-btn-ghost"
                onClick={() => openAuth('register')}
                data-testid="button-guest-register"
              >
                <span>إنشاء حساب جديد</span>
              </button>
            </div>
          </section>
        ) : (
          <>
            <section className="mizan-acc-hero" aria-label="ملخص الحساب" data-testid="section-account-hero">
              <div className="mizan-acc-hero-top">
                <div className="mizan-acc-identity">
                  <div className="mizan-acc-avatar" aria-hidden="true">
                    {displayName.slice(0, 1)}
                  </div>
                  <div className="mizan-acc-identity-text">
                    <h1 data-testid="text-account-display-name">{displayName}</h1>
                    <div className="mizan-acc-submeta">
                      {username && (
                        <span className="mizan-acc-handle" data-testid="text-account-username">
                          @{username}
                        </span>
                      )}
                      <span className="mizan-acc-rls">
                        <ShieldCheck size={13} aria-hidden="true" />
                        بياناتك خاصة ومحمية
                      </span>
                    </div>
                  </div>
                </div>
                {!editingProfile && (
                  <button
                    type="button"
                    className="mizan-acc-edit-btn"
                    onClick={startEditingProfile}
                    data-testid="button-edit-profile"
                  >
                    <Pencil size={15} aria-hidden="true" />
                    <span>تعديل الملف الشخصي</span>
                  </button>
                )}
              </div>

              <div className="mizan-acc-metrics">
                <div className="mizan-acc-metric">
                  <span>الراتب الشهري</span>
                  <strong data-testid="text-account-salary">
                    {salaryValue > 0 ? `${money(salaryValue)} د.ك` : 'غير محدد'}
                  </strong>
                </div>
                <div className="mizan-acc-metric">
                  <span>يوم نزول الراتب</span>
                  <strong data-testid="text-account-salary-day">
                    {profile.salaryDay ? `يوم ${profile.salaryDay} من كل شهر` : 'غير محدد'}
                  </strong>
                </div>
                <div className="mizan-acc-metric">
                  <span>البريد الإلكتروني المسجّل</span>
                  <strong className={profile.email ? 'ltr' : ''} data-testid="text-account-email">
                    {profile.email || 'لم يُضف بعد'}
                  </strong>
                </div>
              </div>
            </section>

            <div className="mizan-acc-grid">
              <div className="mizan-acc-col">
                <section className="mizan-acc-card" aria-labelledby="profile-info-heading" data-testid="card-profile-info">
                  <div className="mizan-acc-card-head">
                    <div className="mizan-acc-card-title">
                      <div className="mizan-acc-card-icon">
                        <UserRound size={18} aria-hidden="true" />
                      </div>
                      <div>
                        <h2 id="profile-info-heading">البيانات الشخصية والراتب</h2>
                        <p>تُستخدم هذه البيانات في لوحة ميزان وحسابات المستشار الذكي.</p>
                      </div>
                    </div>
                  </div>

                  {editingProfile ? (
                    <form className="mizan-acc-form" onSubmit={handleSaveProfile} noValidate data-testid="form-edit-profile">
                      <div className="mizan-acc-field">
                        <label htmlFor="acc-display-name">الاسم المفضل</label>
                        <input
                          id="acc-display-name"
                          className="mizan-acc-input"
                          type="text"
                          placeholder="مثال: سارة أو محمد"
                          data-testid="input-profile-display-name"
                          {...profileForm.register('displayName')}
                        />
                        {profileForm.formState.errors.displayName && (
                          <span className="mizan-acc-error">
                            {profileForm.formState.errors.displayName.message}
                          </span>
                        )}
                      </div>

                      <div className="mizan-acc-field">
                        <label htmlFor="acc-email">
                          البريد الإلكتروني <small>(اختياري — للتذكير بالمواعيد)</small>
                        </label>
                        <input
                          id="acc-email"
                          className="mizan-acc-input"
                          type="email"
                          dir="ltr"
                          placeholder="name@example.com"
                          data-testid="input-profile-email"
                          {...profileForm.register('email')}
                        />
                        {profileForm.formState.errors.email && (
                          <span className="mizan-acc-error">
                            {profileForm.formState.errors.email.message}
                          </span>
                        )}
                      </div>

                      <div className="mizan-acc-form-row">
                        <div className="mizan-acc-field">
                          <label htmlFor="acc-salary">الراتب الشهري (د.ك)</label>
                          <input
                            id="acc-salary"
                            className="mizan-acc-input"
                            type="number"
                            min="0.01"
                            step="0.01"
                            inputMode="decimal"
                            data-testid="input-profile-salary"
                            {...profileForm.register('salary')}
                          />
                          {profileForm.formState.errors.salary && (
                            <span className="mizan-acc-error">
                              {profileForm.formState.errors.salary.message}
                            </span>
                          )}
                        </div>

                        <div className="mizan-acc-field">
                          <label htmlFor="acc-salary-day">يوم نزول الراتب (١–٣١)</label>
                          <input
                            id="acc-salary-day"
                            className="mizan-acc-input"
                            type="number"
                            min="1"
                            max="31"
                            step="1"
                            inputMode="numeric"
                            data-testid="input-profile-salary-day"
                            {...profileForm.register('salaryDay')}
                          />
                          {profileForm.formState.errors.salaryDay && (
                            <span className="mizan-acc-error">
                              {profileForm.formState.errors.salaryDay.message}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mizan-acc-actions">
                        <button
                          type="submit"
                          className="mizan-acc-btn-primary"
                          disabled={profileSaving}
                          data-testid="button-save-profile"
                        >
                          {profileSaving ? (
                            <LoaderCircle size={15} className="mizan-spin" aria-hidden="true" />
                          ) : (
                            <Check size={15} aria-hidden="true" />
                          )}
                          <span>{profileSaving ? 'جارٍ الحفظ...' : 'حفظ التعديلات'}</span>
                        </button>
                        <button
                          type="button"
                          className="mizan-acc-btn-ghost"
                          disabled={profileSaving}
                          onClick={() => setEditingProfile(false)}
                          data-testid="button-cancel-profile"
                        >
                          <X size={15} aria-hidden="true" />
                          <span>إلغاء</span>
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="mizan-acc-info-list">
                      <div className="mizan-acc-info-row">
                        <span>الاسم المفضل</span>
                        <strong>{displayName}</strong>
                      </div>
                      <div className="mizan-acc-info-row">
                        <span>اسم المستخدم</span>
                        <strong className="ltr">@{username}</strong>
                      </div>
                      <div className="mizan-acc-info-row">
                        <span>البريد الإلكتروني</span>
                        <strong className={profile.email ? 'ltr' : 'muted'}>
                          {profile.email || 'لم يُضف بريد إلكتروني'}
                        </strong>
                      </div>
                      <div className="mizan-acc-info-row">
                        <span>الراتب الشهري</span>
                        <strong>{salaryValue > 0 ? `${money(salaryValue)} د.ك` : 'غير محدد'}</strong>
                      </div>
                      <div className="mizan-acc-info-row">
                        <span>يوم نزول الراتب</span>
                        <strong className={profile.salaryDay ? '' : 'muted'}>
                          {profile.salaryDay ? `اليوم ${profile.salaryDay}` : 'غير محدد'}
                        </strong>
                      </div>
                    </div>
                  )}
                </section>

                <section className="mizan-acc-card" aria-labelledby="security-heading" data-testid="card-account-security">
                  <div className="mizan-acc-card-head">
                    <div className="mizan-acc-card-title">
                      <div className="mizan-acc-card-icon gold">
                        <KeyRound size={18} aria-hidden="true" />
                      </div>
                      <div>
                        <h2 id="security-heading">الأمان وتغيير كلمة المرور</h2>
                        <p>كلمة المرور مشفّرة بالكامل ولا تُعرض أو تُخزّن كنص ظاهر.</p>
                      </div>
                    </div>
                  </div>

                  <form className="mizan-acc-form" onSubmit={handlePasswordSubmit} noValidate data-testid="form-change-password">
                    <div className="mizan-acc-field">
                      <label htmlFor="acc-new-password">كلمة المرور الجديدة</label>
                      <div className="mizan-acc-input-wrap">
                        <input
                          id="acc-new-password"
                          className="mizan-acc-input has-eye"
                          type={showNewPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          placeholder="٨ أحرف على الأقل"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          data-testid="input-new-password"
                        />
                        <button
                          type="button"
                          className="mizan-acc-eye"
                          aria-label={showNewPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                          onClick={() => setShowNewPassword((v) => !v)}
                        >
                          {showNewPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </div>

                    <div className="mizan-acc-field">
                      <label htmlFor="acc-confirm-password">تأكيد كلمة المرور الجديدة</label>
                      <div className="mizan-acc-input-wrap">
                        <input
                          id="acc-confirm-password"
                          className="mizan-acc-input has-eye"
                          type={showConfirmPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          placeholder="أعيدي كتابة كلمة المرور الجديدة"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          data-testid="input-confirm-new-password"
                        />
                        <button
                          type="button"
                          className="mizan-acc-eye"
                          aria-label={showConfirmPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                          onClick={() => setShowConfirmPassword((v) => !v)}
                        >
                          {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </div>

                    {passwordStatus && (
                      <div
                        className={`mizan-acc-status-msg ${passwordStatus.kind}`}
                        role="status"
                        data-testid="status-password-result"
                      >
                        {passwordStatus.kind === 'ok' ? <Check size={15} /> : <X size={15} />}
                        <span>{passwordStatus.text}</span>
                      </div>
                    )}

                    <div className="mizan-acc-actions">
                      <button
                        type="submit"
                        className="mizan-acc-btn-primary"
                        disabled={passwordPending || !newPassword || !confirmPassword}
                        data-testid="button-update-password"
                      >
                        {passwordPending ? (
                          <LoaderCircle size={15} className="mizan-spin" aria-hidden="true" />
                        ) : (
                          <KeyRound size={15} aria-hidden="true" />
                        )}
                        <span>{passwordPending ? 'جارٍ التحديث...' : 'تحديث كلمة المرور'}</span>
                      </button>
                    </div>
                  </form>
                </section>
              </div>

              <div className="mizan-acc-col">
                <section className="mizan-acc-card" aria-labelledby="notifications-heading" data-testid="card-account-notifications">
                  <div className="mizan-acc-card-head">
                    <div className="mizan-acc-card-title">
                      <div className="mizan-acc-card-icon">
                        <Bell size={18} aria-hidden="true" />
                      </div>
                      <div>
                        <h2 id="notifications-heading">التنبيهات والإشعارات</h2>
                        <p>تحكّمي في التذكيرات التي تهمك كل شهر.</p>
                      </div>
                    </div>
                  </div>

                  <div className="mizan-acc-toggle-list">
                    <div className="mizan-acc-toggle-row">
                      <div className="mizan-acc-toggle-copy">
                        <strong>تذكير بمواعيد الدفعات القادمة</strong>
                        <span>إشعار قبل استحقاق الأقساط والاشتراكات.</span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        className="mizan-acc-switch"
                        aria-checked={notificationPrefs.paymentReminders}
                        aria-label="تذكير بمواعيد الدفعات القادمة"
                        disabled={notifSaving}
                        onClick={() => void toggleNotif('paymentReminders')}
                        data-testid="switch-notif-payments"
                      />
                    </div>

                    <div className="mizan-acc-toggle-row">
                      <div className="mizan-acc-toggle-copy">
                        <strong>تذكير يوم نزول الراتب</strong>
                        <span>تنبيه لطيف لمراجعة خطة الشهر عند نزول راتبك.</span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        className="mizan-acc-switch"
                        aria-checked={notificationPrefs.salaryReminder}
                        aria-label="تذكير يوم نزول الراتب"
                        disabled={notifSaving}
                        onClick={() => void toggleNotif('salaryReminder')}
                        data-testid="switch-notif-salary"
                      />
                    </div>

                    <div className="mizan-acc-toggle-row">
                      <div className="mizan-acc-toggle-copy">
                        <strong>ملخص المصاريف الشهري</strong>
                        <span>مقارنة هادئة لمصاريفك في نهاية كل شهر.</span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        className="mizan-acc-switch"
                        aria-checked={notificationPrefs.monthlySummary}
                        aria-label="ملخص المصاريف الشهري"
                        disabled={notifSaving}
                        onClick={() => void toggleNotif('monthlySummary')}
                        data-testid="switch-notif-summary"
                      />
                    </div>
                  </div>
                </section>

                <section className="mizan-acc-card" aria-labelledby="session-heading" data-testid="card-account-session">
                  <div className="mizan-acc-card-head">
                    <div className="mizan-acc-card-title">
                      <div className="mizan-acc-card-icon terra">
                        <LogOut size={18} aria-hidden="true" />
                      </div>
                      <div>
                        <h2 id="session-heading">الجلسة وتسجيل الخروج</h2>
                        <p>يمكنك تسجيل الخروج بأمان من هذا الجهاز في أي وقت.</p>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="mizan-acc-btn-danger"
                    onClick={handleLogout}
                    data-testid="button-account-logout"
                  >
                    <LogOut size={16} aria-hidden="true" />
                    <span>تسجيل الخروج</span>
                  </button>
                </section>
              </div>
            </div>
          </>
        )}
      </div>

      {authMode && (
        <MizanAuthDialog
          mode={authMode}
          pending={authPending}
          error={authError}
          onClose={() => setAuthMode(null)}
          onModeChange={(nextMode) => {
            setAuthMode(nextMode);
            onOpenAuth(nextMode);
          }}
          onSubmit={async (nextUsername, nextPassword) => {
            if (!onAuthSubmit) return false;
            const ok = await onAuthSubmit(authMode, nextUsername, nextPassword);
            if (ok) setAuthMode(null);
            return ok;
          }}
          onGoogle={() => {
            setAuthMode(null);
            onGoogleSignIn?.();
          }}
        />
      )}
    </main>
  );
}
