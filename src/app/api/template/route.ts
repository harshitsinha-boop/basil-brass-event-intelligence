import { buildTemplateWorkbook } from "@/lib/excel/parser";

export const dynamic = "force-dynamic";
export async function GET() {
  const buf = buildTemplateWorkbook();
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="BasilBrass_Input_Template.xlsx"',
    },
  });
}
