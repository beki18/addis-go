'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  AlertTriangle,
  BadgeCheck,
  Car,
  CreditCard,
  LayoutDashboard,
  LogOut,
  MapPin,
  MessageSquare,
  Receipt,
  Settings2,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar';
import { AuthProvider, useAuth } from '@/components/admin/auth-provider';
import { Skeleton } from '@/components/ui/skeleton';

const NAV = [
  {
    label: 'Overview',
    href: '/admin',
    icon: LayoutDashboard,
    exact: true,
  },
  {
    label: 'Verification',
    href: '/admin/verification',
    icon: BadgeCheck,
    badge: 'driversPending',
  },
  { label: 'Payments', href: '/admin/payments', icon: CreditCard, badge: 'pendingPayments' },
  { label: 'Ride requests', href: '/admin/requests', icon: MapPin },
  { label: 'Trips', href: '/admin/trips', icon: Car },
  { label: 'Disputes', href: '/admin/disputes', icon: AlertTriangle, badge: 'openDisputes' },
  { label: 'Support', href: '/admin/support', icon: MessageSquare, badge: 'openTickets' },
  { label: 'Drivers', href: '/admin/drivers', icon: Users },
  { label: 'Pricing', href: '/admin/pricing', icon: Receipt },
  { label: 'Activity log', href: '/admin/audit', icon: ShieldAlert },
  { label: 'Locations', href: '/admin/locations', icon: Settings2 },
];

function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, signOut } = useAuth();
  const [badges, setBadges] = React.useState<Record<string, number>>({});

  React.useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void (async () => {
      try {
        const { apiFetch } = await import('@/lib/api');
        const data = await apiFetch<{ kpis: Record<string, number> }>('/admin/overview');
        if (!cancelled) {
          setBadges({
            driversPending: data.kpis.driversPending ?? 0,
            pendingPayments: data.kpis.pendingPayments ?? 0,
            openDisputes: data.kpis.openDisputes ?? 0,
            openTickets: data.kpis.openTickets ?? 0,
          });
        }
      } catch {
        /* the badge counts are decorative; a failure must not block the page */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, pathname]);

  React.useEffect(() => {
    if (!loading && !user) router.replace('/admin/login');
  }, [loading, user, router]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted/30">
        <Skeleton className="h-8 w-48" />
      </div>
    );
  }

  if (!user) return null;

  return (
    <SidebarProvider>
      <Sidebar>
        <SidebarHeader>
          <div className="flex items-center gap-2 px-2 py-1.5">
            <div className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Car className="size-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">Addis Go</p>
              <p className="truncate text-xs text-muted-foreground">Operations</p>
            </div>
          </div>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Manage</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {NAV.map((item) => {
                  const active = item.exact
                    ? pathname === item.href
                    : pathname.startsWith(item.href);
                  const count = item.badge ? (badges[item.badge] ?? 0) : 0;
                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton asChild isActive={active}>
                        <Link href={item.href}>
                          <item.icon />
                          <span className="flex-1">{item.label}</span>
                          {count > 0 ? (
                            <span className="rounded-full bg-destructive px-1.5 py-0.5 text-[11px] font-semibold text-destructive-foreground">
                              {count}
                            </span>
                          ) : null}
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <div className="px-2 py-1.5">
            <p className="truncate text-sm font-medium">{user.name}</p>
            <p className="truncate text-xs text-muted-foreground">{user.phone}</p>
          </div>
          <Button
            variant="ghost"
            className="w-full justify-start"
            onClick={() => {
              void signOut().then(() => toast.success('Signed out.'));
            }}
          >
            <LogOut />
            Sign out
          </Button>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset>
        <header className="flex h-14 shrink-0 items-center gap-3 border-b px-4">
          <SidebarTrigger className="lg:hidden" />
          <p className="text-sm text-muted-foreground">
            {NAV.find((n) => (n.exact ? pathname === n.href : pathname.startsWith(n.href)))?.label ??
              'Addis Go'}
          </p>
        </header>
        <div className="flex-1 overflow-y-auto">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <AdminShell>{children}</AdminShell>
    </AuthProvider>
  );
}
