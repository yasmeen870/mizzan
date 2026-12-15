import { useEffect } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ArrowLeft, KeyRound, LoaderCircle, LockKeyhole, UserRound, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';

export type AuthMode = 'login' | 'register';
export type MizanAuthDialogProps = {
  mode: AuthMode;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onModeChange: (mode: AuthMode) => void;
  onSubmit: (username: string, password: string) => void;
  onGoogle: () => void;
};
const schema = z.object({
  username: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,23}$/, 'استخدمي ٣ إلى ٢٤ حرفاً أو رقماً أو الرمز . _ -'),
  password: z.string().min(10, 'كلمة المرور يجب أن تكون ١٠ أحرف على الأقل'),
  confirmPassword: z.string().optional(),
}).superRefine((values, context) => {
  if (values.confirmPassword && values.confirmPassword !== values.password) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['confirmPassword'], message: 'كلمتا المرور غير متطابقتين' });
  }
});

export function MizanAuthDialog({ mode, pending, error, onClose, onModeChange, onSubmit, onGoogle }: MizanAuthDialogProps) {
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { username: '', password: '', confirmPassword: '' },
  });
  useEffect(() => { form.reset({ username: '', password: '', confirmPassword: '' }); }, [mode, form]);
  const register = mode === 'register';
  return <div className="mizan-dialog-backdrop mizan-auth-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="mizan-dialog mizan-auth-dialog" role="dialog" aria-modal="true" aria-labelledby="mizan-auth-title" dir="rtl" data-testid="dialog-auth">
      <button type="button" className="mizan-dialog-x" onClick={onClose} aria-label="إغلاق" data-testid="button-auth-close"><X /></button>
      <div className="mizan-auth-mark"><KeyRound /></div>
      <span className="mizan-kicker">مساحتك المالية</span>
      <h2 id="mizan-auth-title">{register ? 'أنشئي حسابك في ميزان' : 'أهلاً بعودتك'}</h2>
      <p>{register ? 'حسابك يجمع تفاصيل التزاماتك ويخلي صورتك المالية قريبة.' : 'دخولك يفتح لك ملخصاتك ومتابعة الجمعية.'}</p>
      <Form {...form}>
        <form className="mizan-form" onSubmit={form.handleSubmit((values) => {
          if (register && !values.confirmPassword) {
            form.setError('confirmPassword', { type: 'manual', message: 'أعيدي كتابة كلمة المرور' });
            return;
          }
          onSubmit(values.username.trim(), values.password);
        })}>
          <FormField control={form.control} name="username" render={({ field }) => <FormItem><FormLabel>اسم المستخدم</FormLabel><FormControl><div className="mizan-auth-input-wrap"><UserRound /><Input {...field} autoComplete="username" placeholder="اسم المستخدم" data-testid="input-auth-username" /></div></FormControl><FormMessage /></FormItem>} />
          <FormField control={form.control} name="password" render={({ field }) => <FormItem><FormLabel>كلمة المرور</FormLabel><FormControl><div className="mizan-auth-input-wrap"><LockKeyhole /><Input {...field} type="password" autoComplete={register ? 'new-password' : 'current-password'} placeholder="١٠ أحرف على الأقل" data-testid="input-auth-password" /></div></FormControl><FormMessage /></FormItem>} />
          {register && <FormField control={form.control} name="confirmPassword" render={({ field }) => <FormItem><FormLabel>تأكيد كلمة المرور</FormLabel><FormControl><div className="mizan-auth-input-wrap"><LockKeyhole /><Input {...field} type="password" autoComplete="new-password" placeholder="أعيدي كتابة كلمة المرور" data-testid="input-auth-confirm-password" /></div></FormControl><FormMessage /></FormItem>} />}
          {error && <p className="mizan-auth-error" role="alert" data-testid="status-auth-error">{error}</p>}
          <Button type="submit" className="mizan-auth-submit" disabled={pending} data-testid="button-auth-submit">{pending ? <LoaderCircle className="mizan-spin" /> : <>{register ? 'إنشاء الحساب' : 'تسجيل الدخول'}<ArrowLeft /></>}</Button>
        </form>
      </Form>
      <div className="mizan-auth-divider"><span>أو</span></div>
      <Button type="button" variant="outline" className="mizan-google-button" onClick={onGoogle} disabled={pending} data-testid="button-google-sign-in">
        <span className="mizan-google-g" aria-hidden="true">G</span> المتابعة باستخدام Google
      </Button>
      <div className="mizan-auth-switch"><span>{register ? 'عندك حساب بالفعل؟' : 'جديدة على ميزان؟'}</span><button type="button" onClick={() => onModeChange(register ? 'login' : 'register')} data-testid="button-auth-mode">{register ? 'تسجيل الدخول' : 'إنشاء حساب'}</button></div>
       <div className="mizan-auth-safe"><LockKeyhole /><span>{register ? 'لا يُطلب بريدك الآن؛ احفظي كلمة المرور لأن الاسترداد غير متاح.' : 'بياناتك المالية تبقى خاصة وآمنة.'}</span></div>
    </section>
  </div>;
}

export default MizanAuthDialog;
