import { prisma } from "../lib/prisma";
// import { HttpError } from "../lib/http";
import { HttpError, TemplateInput } from "../utility/types";
import { MAX_TEMPLATES } from "../utility/constance";

export function listTemplates(tenantId: string) {
  return prisma.messageTemplate.findMany({ where: { tenantId }, orderBy: { name: "asc" } });
}

export async function createTemplate(tenantId: string, body: TemplateInput) {
  if ((await prisma.messageTemplate.count({ where: { tenantId } })) >= MAX_TEMPLATES) {
    throw new HttpError(409, `You can keep at most ${MAX_TEMPLATES} templates`);
  }
  return prisma.messageTemplate.create({ data: { ...body, tenantId } });
}

export async function updateTemplate(tenantId: string, id: string, body: Partial<TemplateInput>) {
  const r1 = await prisma.messageTemplate.updateMany({ where: { id, tenantId }, data: body });
  if (!r1.count) throw new HttpError(404, "Not found");
  return prisma.messageTemplate.findUniqueOrThrow({ where: { id } });
}

export async function deleteTemplate(tenantId: string, id: string) {
  const r1 = await prisma.messageTemplate.deleteMany({ where: { id, tenantId } });
  if (!r1.count) throw new HttpError(404, "Not found");
  return { ok: true };
}
