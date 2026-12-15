import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, CalendarDays, Check, Coins, LoaderCircle, Mail, Sparkles, UserRound } from 'lucide-react';
import './MizanOnboarding.css';

export type OnboardingPayload = {
  displayName: string;
  email: string | null;
  salary: number;
  salaryDay: number;
};

type MizanOnboardingProps = {
  initialName?: string;
  pending?: boolean;
  onComplete: (payload: OnboardingPayload) => Promise<boolean>;
};

const TOTAL_STEPS = 4;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function MizanOnboarding({
  initialName = '',
  pending = false,
  onComplete,
}: MizanOnboardingProps) {
  const [step, setStep] = useState(1);
  const [displayName, setDisplayName] = useState(initialName);
  const [email, setEmail] = useState('');
  const [salary, setSalary] = useState('');
  const [salaryDay, setSalaryDay] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setError(null);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => window.clearTimeout(timer);
  }, [step]);

  const validateCurrentStep = (): boolean => {
    setError(null);
    if (step === 1) {
      const cleaned = displayName.trim();
      if (cleaned.length < 2) {
        setError('اكتب اسماً من حرفين على الأقل.');
        return false;
      }
      if (cleaned.length > 40) {
        setError('الاسم طويل جداً، اجعله ٤٠ حرفاً أو أقل.');
        return false;
      }
      return true;
    }

    if (step === 2) {
      const cleaned = email.trim();
      if (cleaned && !EMAIL_PATTERN.test(cleaned)) {
        setError('أدخل بريداً إلكترونياً صحيحاً أو اضغط تخطي.');
        return false;
      }
      return true;
    }

    if (step === 3) {
      const parsed = Number(salary);
      if (!salary.trim() || !Number.isFinite(parsed) || parsed <= 0) {
        setError('أدخل راتبك الشهري برقم صحيح أكبر من صفر.');
        return false;
      }
      if (parsed > 1_000_000) {
        setError('يرجى إدخال مبلغ واقعي.');
        return false;
      }
      return true;
    }

    const day = Number(salaryDay);
    if (!salaryDay.trim() || !Number.isInteger(day) || day < 1 || day > 31) {
      setError('أدخل يوماً صحيحاً بين ١ و ٣١.');
      return false;
    }
    return true;
  };

  const handleNext = async (event?: FormEvent) => {
    event?.preventDefault();
    if (pending) return;
    if (!validateCurrentStep()) return;

    if (step < TOTAL_STEPS) {
      setStep((current) => current + 1);
      return;
    }

    const saved = await onComplete({
      displayName: displayName.trim(),
      email: email.trim() ? email.trim().toLowerCase() : null,
      salary: Number(salary),
      salaryDay: Number(salaryDay),
    });
    if (!saved) {
      setError('تعذر حفظ البيانات الآن. حاول مرة أخرى.');
    }
  };

  const handleSkipEmail = () => {
    if (pending) return;
    setEmail('');
    setError(null);
    setStep(3);
  };

  const handleBack = () => {
    if (pending || step <= 1) return;
    setError(null);
    setStep((current) => current - 1);
  };

  const stepIcon =
    step === 1 ? <UserRound /> :
    step === 2 ? <Mail /> :
    step === 3 ? <Coins /> :
    <CalendarDays />;

  const stepQuestion =
    step === 1 ? 'شو الاسم اللي تحبي نناديك فيه؟' :
    step === 2 ? 'إيميلك؟' :
    step === 3 ? 'كم راتبك الشهري؟' :
    'أي يوم ينزل راتبك؟';

  return (
    <div className="mizan-ob-page" dir="rtl" lang="ar" data-testid="screen-onboarding">
      {/* Subtle botanical & scale decorative backdrop */}
      <svg className="mizan-ob-bg-art" viewBox="0 0 1200 800" fill="none" aria-hidden="true">
        <circle cx="1040" cy="140" r="240" stroke="#FAF7F0" strokeOpacity="0.06" strokeWidth="1.5" />
        <circle cx="1040" cy="140" r="165" stroke="#C9A24B" strokeOpacity="0.11" strokeWidth="1" strokeDasharray="5 8" />
        <circle cx="140" cy="680" r="270" stroke="#FAF7F0" strokeOpacity="0.06" strokeWidth="1.5" />
        <path d="M90 190 Q 170 110 260 175 T 420 155" stroke="#7A9E7E" strokeOpacity="0.16" strokeWidth="1.5" />
        <path d="M840 650 Q 940 570 1050 635 T 1180 610" stroke="#C9A24B" strokeOpacity="0.16" strokeWidth="1.5" />
      </svg>

      <div className="mizan-ob-brand">
        <img src={`${import.meta.env.BASE_URL}mizan-logo.png`} alt="" aria-hidden="true" />
        <span>ميزان</span>
      </div>

      <section className="mizan-ob-card" aria-labelledby="mizan-ob-question" data-testid="card-onboarding">
        <svg className="mizan-ob-card-art" viewBox="0 0 360 160" fill="none" aria-hidden="true">
          <circle cx="48" cy="24" r="90" stroke="#FAF7F0" strokeOpacity="0.07" strokeWidth="1.2" />
          <circle cx="48" cy="24" r="56" stroke="#C9A24B" strokeOpacity="0.14" strokeWidth="1" />
          <path d="M265 130 C 290 95, 330 95, 355 125" stroke="#7A9E7E" strokeOpacity="0.2" strokeWidth="1.3" />
          <circle cx="315" cy="40" r="3" fill="#C9A24B" fillOpacity="0.45" />
          <circle cx="295" cy="54" r="2" fill="#FAF7F0" fillOpacity="0.3" />
        </svg>

        <div className="mizan-ob-top">
          <div className="mizan-ob-progress-row">
            <span className="mizan-ob-step-label" data-testid="text-onboarding-step">
              <Sparkles aria-hidden="true" /> الخطوة {step} من {TOTAL_STEPS}
            </span>
            <div className="mizan-ob-progress" role="progressbar" aria-valuenow={step} aria-valuemin={1} aria-valuemax={TOTAL_STEPS}>
              {Array.from({ length: TOTAL_STEPS }, (_, idx) => (
                <span key={idx} className={idx < step ? 'active' : ''} />
              ))}
            </div>
          </div>
        </div>

        <form className="mizan-ob-form" onSubmit={handleNext} noValidate>
          <div className="mizan-ob-icon" aria-hidden="true">{stepIcon}</div>
          <h1 id="mizan-ob-question" className="mizan-ob-question">{stepQuestion}</h1>

          {step === 1 && (
            <div className="mizan-ob-field">
              <input
                ref={inputRef}
                type="text"
                value={displayName}
                onChange={(e) => { setDisplayName(e.target.value); setError(null); }}
                placeholder="مثال: سارة أو محمد"
                maxLength={40}
                autoComplete="given-name"
                data-testid="input-onboarding-name"
              />
              <p className="mizan-ob-hint">سيظهر هذا الاسم في الترحيب اليومي ومع المستشار الذكي.</p>
            </div>
          )}

          {step === 2 && (
            <div className="mizan-ob-field">
              <input
                ref={inputRef}
                type="email"
                dir="ltr"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setError(null); }}
                placeholder="name@example.com"
                autoComplete="email"
                data-testid="input-onboarding-email"
              />
              <p className="mizan-ob-hint">نستخدمه لتذكيرك بالمواعيد</p>
            </div>
          )}

          {step === 3 && (
            <div className="mizan-ob-field">
              <div className="mizan-ob-input-suffix">
                <input
                  ref={inputRef}
                  type="number"
                  min="0.01"
                  step="0.01"
                  inputMode="decimal"
                  value={salary}
                  onChange={(e) => { setSalary(e.target.value); setError(null); }}
                  placeholder="مثال: 950"
                  data-testid="input-onboarding-salary"
                />
                <span>د.ك</span>
              </div>
              <p className="mizan-ob-hint">صافي الراتب الشهري بالدينار الكويتي لحساب المتبقي بدقة.</p>
            </div>
          )}

          {step === 4 && (
            <div className="mizan-ob-field">
              <input
                ref={inputRef}
                type="number"
                min="1"
                max="31"
                step="1"
                inputMode="numeric"
                value={salaryDay}
                onChange={(e) => { setSalaryDay(e.target.value); setError(null); }}
                placeholder="رقم من 1 إلى 31 (مثلاً 25)"
                data-testid="input-onboarding-salary-day"
              />
              <p className="mizan-ob-hint">يساعدك ميزان على ترتيب مواعيد دفعاتك حول يوم نزول الراتب.</p>
            </div>
          )}

          {error && (
            <p className="mizan-ob-error" role="alert" data-testid="status-onboarding-error">
              {error}
            </p>
          )}

          <div className="mizan-ob-actions">
            {step > 1 ? (
              <button
                type="button"
                className="mizan-ob-back"
                onClick={handleBack}
                disabled={pending}
                data-testid="button-onboarding-back"
              >
                <ArrowRight aria-hidden="true" />
                <span>رجوع</span>
              </button>
            ) : (
              <span />
            )}

            <div className="mizan-ob-actions-end">
              {step === 2 && (
                <button
                  type="button"
                  className="mizan-ob-skip"
                  onClick={handleSkipEmail}
                  disabled={pending}
                  data-testid="button-onboarding-skip"
                >
                  تخطي
                </button>
              )}

              <button
                type="submit"
                className="mizan-ob-next"
                disabled={pending}
                data-testid="button-onboarding-next"
              >
                {pending ? (
                  <LoaderCircle className="mizan-spin" aria-hidden="true" />
                ) : step === TOTAL_STEPS ? (
                  <>
                    <span>ابدأ مع ميزان</span>
                    <Check aria-hidden="true" />
                  </>
                ) : (
                  <>
                    <span>التالي</span>
                    <ArrowLeft aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}

export default MizanOnboarding;
