import { isAdminAuthenticated } from "@/lib/admin-auth";
import { saveUploadedImage } from "@/lib/store-data";

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated())) {
    return Response.json({ error: "Admin login required." }, { status: 401 });
  }
  try {
    const formData = await request.formData();
    const files = formData
      .getAll("files")
      .filter((entry): entry is File => entry instanceof File && entry.size > 0);

    if (files.length === 0) {
      return Response.json({ error: "Please select at least one image file." }, { status: 400 });
    }

    const urls: string[] = [];
    for (const file of files) {
      urls.push(await saveUploadedImage(file));
    }

    return Response.json({ ok: true, urls });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Image upload failed.";
    return Response.json({ error: message }, { status: 400 });
  }
}
