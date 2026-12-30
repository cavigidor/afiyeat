import * as z from 'zod';

// Shared form rules are kept independent of UI so dependency upgrades can verify
// actual validation and resolver messages without network or native services.
export const signInSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export const resetPasswordSchema = z.object({
  code: z.string().length(6, 'Enter the 6-digit code'),
  newPassword: z.string().min(6, 'Password must be at least 6 characters'),
  confirmNewPassword: z.string(),
}).refine((data) => data.newPassword === data.confirmNewPassword, {
  message: "Passwords don't match",
  path: ['confirmNewPassword'],
});
export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;

export const signUpSchema = z.object({
  username: z.string().min(3, 'Username must be at least 3 characters').max(20),
  email: z.string().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  confirmPassword: z.string(),
  // App Store guideline 1.2: users of an app with user-generated content
  // must agree to terms that rule out objectionable content and abuse.
  acceptTerms: z.boolean().refine((v) => v, {
    message: 'Please agree to the Terms and Privacy Policy to continue',
  }),
}).refine((data) => data.password === data.confirmPassword, {
  message: "Passwords don't match",
  path: ['confirmPassword'],
});

export type SignInValues = z.infer<typeof signInSchema>;
export type SignUpValues = z.infer<typeof signUpSchema>;

export const profileSchema = z.object({
  username: z.string().min(3, 'Username must be at least 3 characters').max(20),
  display_name: z.string().max(50).optional(),
  bio: z.string().max(160).optional(),
  is_private: z.boolean(),
});

export type ProfileValues = z.infer<typeof profileSchema>;

