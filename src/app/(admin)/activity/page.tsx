"use client";

import { useQuery } from "@tanstack/react-query";
import { LogIn, LogOut } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { Badge, PageHeader, Panel, Skeleton } from "@/design-system";
import {
  fetchActivity,
  formatActivityDate,
  getActivityLabel,
  getActivityMetadata,
} from "./utils";

export default function ActivityPage() {
  const { t } = useLanguage();
  const activity = useQuery({
    queryKey: ["activity"],
    queryFn: fetchActivity,
  });

  return (
    <div className="space-y-6">
      <PageHeader title={t("activity.title")} description={t("activity.description")} />

      <Panel asChild padding="none" className="overflow-x-auto">
        <section role="region" tabIndex={0} aria-label={t("activity.title")}>
          <table className="w-full min-w-[760px] table-fixed text-left">
            <thead className="border-b border-line-subtle bg-surface-subtle text-xs font-semibold uppercase tracking-wide text-fg-muted">
              <tr>
                <th scope="col" className="w-32 px-5 py-3">{t("activity.col.activity")}</th>
                <th scope="col" className="px-5 py-3">{t("activity.col.user")}</th>
                <th scope="col" className="w-64 px-5 py-3">{t("activity.col.device")}</th>
                <th scope="col" className="w-48 px-5 py-3">{t("activity.col.time")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-subtle">
              {activity.isLoading &&
                Array.from({ length: 7 }, (_, index) => (
                  <tr key={index}>
                    <td className="px-5 py-4">
                      <Skeleton className="h-6 w-20" />
                    </td>
                    <td className="px-5 py-4">
                      <Skeleton className="h-9 w-48" />
                    </td>
                    <td className="px-5 py-4">
                      <Skeleton className="h-9 w-40" />
                    </td>
                    <td className="px-5 py-4">
                      <Skeleton className="h-4 w-32" />
                    </td>
                  </tr>
                ))}
              {!activity.isLoading && (activity.data ?? []).length === 0 && (
                <tr>
                  <td colSpan={4} className="px-5 py-4 text-sm text-fg-muted">
                    {t("activity.none")}
                  </td>
                </tr>
              )}
              {(activity.data ?? []).map((log) => {
                const metadata = getActivityMetadata(log);
                const Icon = log.action === "auth.logout" ? LogOut : LogIn;
                return (
                  <tr key={log.id} className="align-top hover:bg-surface-subtle/70">
                    <td className="px-5 py-4">
                      <Badge variant="outline" className="gap-1">
                        <Icon className="h-3 w-3" />
                        {getActivityLabel(log.action, t)}
                      </Badge>
                    </td>
                    <td className="px-5 py-4">
                      <p className="flex flex-col truncate no-font-mono">
                        <span>{log.actorEmail ?? t("activity.unknownEmail")}</span>
                      </p>
                      <small className="text-fg-muted">
                        {metadata.city || t("activity.unknownCity")} •{" "}
                        {metadata.country || t("activity.unknownCountry")}
                      </small>
                    </td>
                    <td className="px-5 py-4">
                      <p className="flex flex-col truncate no-font-mono">
                        {metadata.device ?? t("activity.unknownDevice")}
                      </p>

                      <small className="text-fg-muted">
                        {metadata.platform || t("activity.unknownPlatform")} •{" "}
                        {metadata.ipAddress ?? t("activity.unknownIp")}
                      </small>
                    </td>
                    <td className="px-5 py-4 text-sm text-fg-muted">
                      {formatActivityDate(log.createdAt)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      </Panel>
    </div>
  );
}
