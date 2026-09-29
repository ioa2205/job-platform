import { config } from "@/lib/config";

export const cvHref = (id: string) => `${config.apiUrl}/api/v1/applications/${encodeURIComponent(id)}/cv.pdf`;
