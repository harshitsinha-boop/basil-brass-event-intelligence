import type { Metadata } from "next";
import Hero from "@/components/landing/Hero";

export const metadata: Metadata = { title: "Basil & Brass — Every guest accounted for" };

export default function Home() {
  return <Hero />;
}
