import { createFileRoute } from "@tanstack/react-router";
import { NotificationsPage } from "@/features/notifications/NotificationsPage";

/** The hiring workspace's own inbox: applicants, postings and verification. Job-search news stays in /notifications. */
export const Route = createFileRoute("/employer/notifications")({ component: () => <NotificationsPage audience="employer" /> });
