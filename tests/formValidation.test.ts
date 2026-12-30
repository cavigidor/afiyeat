import { describe, expect, it } from 'vitest';
import { zodResolver } from '@hookform/resolvers/zod';
import { profileSchema, resetPasswordSchema, signInSchema, signUpSchema } from '@/lib/formValidation';

const opts = { fields: {}, shouldUseNativeValidation: false } as const;

describe('release form validation with Zod 4 and the React Hook Form resolver', () => {
  it('keeps a valid sign-in unchanged and reports invalid input on the proper fields', async () => {
    const resolve = zodResolver(signInSchema);
    const valid = { email: 'name+tag@example.com', password: 'secret' };
    expect(await resolve(valid, undefined, opts)).toEqual({ values: valid, errors: {} });
    const invalid = await resolve({ email: 'not-an-email', password: 'short' }, undefined, opts);
    expect(invalid.values).toEqual({});
    expect(invalid.errors).toMatchObject({ email: { message: 'Invalid email address' } });
    expect(invalid.errors).toMatchObject({ password: { message: 'Password must be at least 6 characters' } });
  });

  it('requires consent and matching passwords for signup', async () => {
    const resolve = zodResolver(signUpSchema);
    const valid = { username: 'tester', email: 'name@example.com', password: 'secret', confirmPassword: 'secret', acceptTerms: true };
    expect(await resolve(valid, undefined, opts)).toEqual({ values: valid, errors: {} });
    const invalid = await resolve({ ...valid, confirmPassword: 'different', acceptTerms: false }, undefined, opts);
    expect(invalid.values).toEqual({});
    expect(invalid.errors).toMatchObject({ confirmPassword: { message: "Passwords don't match" } });
    expect(invalid.errors).toMatchObject({ acceptTerms: { message: 'Please agree to the Terms and Privacy Policy to continue' } });
  });

  it('does not accept a short reset code or mismatched new password', async () => {
    const resolve = zodResolver(resetPasswordSchema);
    const valid = { code: '123456', newPassword: 'secret', confirmNewPassword: 'secret' };
    expect(await resolve(valid, undefined, opts)).toEqual({ values: valid, errors: {} });
    const invalid = await resolve({ ...valid, code: '123', confirmNewPassword: 'different' }, undefined, opts);
    expect(invalid.values).toEqual({});
    expect(invalid.errors).toMatchObject({ code: { message: 'Enter the 6-digit code' } });
    expect(invalid.errors).toMatchObject({ confirmNewPassword: { message: "Passwords don't match" } });
  });

  it('preserves the privacy flag, optional fields and profile bounds', async () => {
    const resolve = zodResolver(profileSchema);
    const valid = { username: 'tester', is_private: false };
    expect(await resolve(valid, undefined, opts)).toEqual({ values: valid, errors: {} });
    const invalid = await resolve({ ...valid, username: 'ab', bio: 'x'.repeat(161), display_name: 'x'.repeat(51) }, undefined, opts);
    expect(invalid.values).toEqual({});
    expect(invalid.errors).toMatchObject({ username: { message: 'Username must be at least 3 characters' } });
    expect(invalid.errors).toHaveProperty('bio');
    expect(invalid.errors).toHaveProperty('display_name');
  });
});
