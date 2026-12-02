import type { Metadata } from "next";
import type { ReactNode } from "react";
import { readLanguage } from "./initial-state";
import "./styles.css";

export const metadata: Metadata = {
  title: "Roundframe",
  description: "Timed quizzes and standings for teams, classes, and events.",
};

export default async function Layout({ children }: { children: ReactNode }) {
  const language = await readLanguage();
  return <html lang={language} dir={language === "ar" ? "rtl" : "ltr"}><body>{children}</body></html>;
}
