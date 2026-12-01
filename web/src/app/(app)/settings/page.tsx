'use client';

import type { ReactNode } from 'react';
import { ChangePasswordForm } from '@/components/settings/change-password-form';
import { DeleteAccount, ExportData, SignOutEverywhere } from '@/components/settings/data-controls';

function Section({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="grid gap-4 border-b border-slate-200 py-6 md:grid-cols-3">
      <div>
        <h2 className="font-medium">{title}</h2>
        <p className="mt-1 text-sm text-slate-500">{description}</p>
      </div>
      <div className="md:col-span-2">{children}</div>
    </section>
  );
}

export default function SettingsPage() {
  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <Section title="Password" description="Changing it signs out every other device.">
        <div className="max-w-sm">
          <ChangePasswordForm />
        </div>
      </Section>
      <Section title="Sessions" description="Lost a device? Sign out everywhere, including here.">
        <SignOutEverywhere />
      </Section>
      <Section title="Your data" description="Download everything we store about you as JSON.">
        <ExportData />
      </Section>
      <Section title="Delete account" description="Removes your account and all data permanently.">
        <DeleteAccount />
      </Section>
    </div>
  );
}
