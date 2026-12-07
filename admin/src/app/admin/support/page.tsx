'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { Loader2, RefreshCw, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { DataState, PageHeader, StatusBadge, TICKET_MAP } from '@/components/admin/ui';
import { apiFetch, timeAgo, type TicketView } from '@/lib/api';

export default function SupportPage() {
  const [tickets, setTickets] = React.useState<TicketView[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [replies, setReplies] = React.useState<Record<number, string>>({});
  const [replyError, setReplyError] = React.useState<Record<number, string>>({});
  const [working, setWorking] = React.useState<number | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ tickets: TicketView[] }>('/admin/tickets');
      setTickets(data.tickets);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the tickets.');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function sendReply(ticket: TicketView) {
    const reply = (replies[ticket.id] ?? '').trim();
    if (reply.length < 2) {
      setReplyError((prev) => ({ ...prev, [ticket.id]: 'Write a reply first.' }));
      return;
    }
    setReplyError((prev) => ({ ...prev, [ticket.id]: '' }));
    setWorking(ticket.id);
    try {
      await apiFetch(`/admin/tickets/${ticket.id}/reply`, {
        method: 'POST',
        body: { reply },
      });
      toast.success('Reply sent to the customer.');
      setReplies((prev) => ({ ...prev, [ticket.id]: '' }));
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send the reply.');
    } finally {
      setWorking(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Support"
        description="Messages from customers and drivers."
        action={
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={loading ? 'animate-spin' : undefined} />
            Refresh
          </Button>
        }
      />

      <div className="space-y-4 p-4 sm:p-6">
        <Card>
          <CardContent className="p-0">
            <DataState
              loading={loading}
              error={error}
              empty={tickets.length === 0}
              onRetry={() => void load()}
              emptyTitle="No support messages"
              emptyDescription="Tickets from the apps arrive here."
            >
              <ul className="divide-y">
                {tickets.map((ticket) => (
                  <li key={ticket.id} className="space-y-3 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">{ticket.subject}</p>
                      <StatusBadge status={ticket.status} map={TICKET_MAP} />
                      <span className="text-sm text-muted-foreground">
                        {ticket.userName} · {ticket.userPhone}
                      </span>
                    </div>
                    <p className="text-sm">{ticket.body}</p>
                    <p className="text-xs text-muted-foreground">Opened {timeAgo(ticket.createdAt)}</p>

                    {ticket.reply ? (
                      <div className="rounded-md border bg-muted/40 p-3 text-sm">
                        <p className="font-medium">Your reply</p>
                        <p className="mt-1">{ticket.reply}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Sent {timeAgo(ticket.repliedAt)}
                        </p>
                      </div>
                    ) : null}

                    <div className="space-y-2">
                      <Label
                        htmlFor={`reply-${ticket.id}`}
                        className="text-xs text-muted-foreground"
                      >
                        Reply
                      </Label>
                      <Textarea
                        id={`reply-${ticket.id}`}
                        rows={2}
                        placeholder="Sorry about the wait. The driver has been told to meet you at the gate."
                        value={replies[ticket.id] ?? ''}
                        onChange={(e) => {
                          setReplies((prev) => ({ ...prev, [ticket.id]: e.target.value }));
                          setReplyError((prev) => ({ ...prev, [ticket.id]: '' }));
                        }}
                        disabled={working !== null}
                        aria-invalid={replyError[ticket.id] !== undefined}
                      />
                      {replyError[ticket.id] ? (
                        <p role="alert" className="text-sm text-destructive">
                          {replyError[ticket.id]}
                        </p>
                      ) : null}
                      <Button
                        size="sm"
                        onClick={() => void sendReply(ticket)}
                        disabled={working !== null}
                      >
                        {working === ticket.id ? (
                          <Loader2 className="animate-spin" />
                        ) : (
                          <Send />
                        )}
                        Send reply
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </DataState>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
