'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Badge, Button, Card, CardContent } from '@archmage/ui';
import {
  getNotificationsAction,
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from '@/app/actions/notification.actions';
import type { NotificationListItem } from '@/services/notification.service';
import { NOTIFICATION_TYPES, REFERENCE_TYPES } from '@/types/notification';
import { Bell, CheckCheck, CheckSquare, Inbox, Loader2 } from 'lucide-react';

function formatDate(d: Date): string {
  return new Date(d).toLocaleString(undefined, {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

function getNotificationHref(item: NotificationListItem): string | null {
  if (item.referenceType === REFERENCE_TYPES.PatientBillEditRequest) {
    return '/approvals?type=edit';
  }
  if (item.referenceType === REFERENCE_TYPES.PatientBillApprovalRequest) {
    return '/approvals?type=actions';
  }
  return null;
}

function getNotificationIcon(type: string) {
  switch (type) {
    case NOTIFICATION_TYPES.ApprovalRequested:
    case NOTIFICATION_TYPES.ApprovalApproved:
    case NOTIFICATION_TYPES.ApprovalRejected:
    case NOTIFICATION_TYPES.ApprovalWithdrawn:
    case NOTIFICATION_TYPES.ApprovalCompleted:
      return <CheckSquare className="h-4 w-4 shrink-0 text-muted-foreground" />;
    default:
      return <Bell className="h-4 w-4 shrink-0 text-muted-foreground" />;
  }
}

export function NotificationsContent() {
  const [items, setItems] = useState<NotificationListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [markingAll, setMarkingAll] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const res = await getNotificationsAction({ limit: 50 });
      setItems(res.items);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleMarkAsRead(id: string) {
    await markNotificationReadAction(id);
    setItems((prev) =>
      prev.map((n) => (n.id === id ? { ...n, readAt: new Date() } : n))
    );
  }

  async function handleMarkAllRead() {
    setMarkingAll(true);
    try {
      const count = await markAllNotificationsReadAction();
      if (count > 0) {
        setItems((prev) =>
          prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date() }))
        );
      }
    } finally {
      setMarkingAll(false);
    }
  }

  const unreadCount = items.filter((n) => !n.readAt).length;

  if (loading) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    );
  }

  if (items.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center py-12 text-center">
          <Inbox className="mb-3 h-12 w-12 text-muted-foreground" />
          <p className="text-muted-foreground">No notifications yet.</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Bill cancel, refund, original-copy, and edit approval updates will appear here.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="p-0">
        {unreadCount > 0 && (
          <div className="flex items-center justify-end border-b border-border px-4 py-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={handleMarkAllRead}
              disabled={markingAll}
              className="gap-1"
            >
              {markingAll ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCheck className="h-4 w-4" />
              )}
              Mark all as read
            </Button>
          </div>
        )}
        <ul className="divide-y divide-border">
          {items.map((item) => {
            const href = getNotificationHref(item);
            const isUnread = !item.readAt;
            const content = (
              <div className="mt-0.5 flex shrink-0 gap-3">
                {getNotificationIcon(item.type)}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p
                      className={
                        isUnread ? 'font-medium text-foreground' : 'text-muted-foreground'
                      }
                    >
                      {item.title}
                    </p>
                    <Badge
                      variant={isUnread ? 'default' : 'secondary'}
                      className={
                        isUnread
                          ? 'text-[10px] font-normal'
                          : 'text-[10px] font-normal text-muted-foreground'
                      }
                    >
                      {isUnread ? 'Unread' : 'Read'}
                    </Badge>
                  </div>
                  {item.message && (
                    <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">
                      {item.message}
                    </p>
                  )}
                  <p className="mt-1 text-xs text-muted-foreground">
                    {formatDate(item.createdAt)}
                  </p>
                </div>
              </div>
            );

            return (
              <li key={item.id}>
                {href ? (
                  <Link
                    href={href}
                    className={`flex px-4 py-3 transition-colors hover:bg-muted/50 ${
                      isUnread ? 'bg-muted/30' : ''
                    }`}
                    onClick={() => handleMarkAsRead(item.id)}
                  >
                    {content}
                  </Link>
                ) : (
                  <div
                    className={`flex items-start justify-between gap-2 px-4 py-3 ${
                      isUnread ? 'bg-muted/30' : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1">{content}</div>
                    {isUnread && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="shrink-0"
                        onClick={() => handleMarkAsRead(item.id)}
                      >
                        Mark read
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
