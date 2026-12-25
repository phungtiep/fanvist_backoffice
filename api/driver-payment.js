// api/driver-payment.js
import { createClient } from "@supabase/supabase-js";

const ALLOWED_METHODS = new Set(["cash", "transfer", "card"]);
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp", "image/heic"]);
const MAX_BYTES = 5 * 1024 * 1024;

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export async function POST(req) {
  try {
    const body = await req.json();
    const {
      driver_id,
      booking_id,
      amount,
      method,
      note,
      paid_at,
      receipt_base64,
      receipt_type,
    } = body || {};

    if (!driver_id || !booking_id) {
      return jsonResponse({ error: "Thiếu thông tin tài xế hoặc booking." }, 400);
    }

    const numericAmount = Math.round(Number(amount));
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return jsonResponse({ error: "Số tiền thu phải lớn hơn 0." }, 400);
    }

    if (!ALLOWED_METHODS.has(method)) {
      return jsonResponse({ error: "Hình thức thu không hợp lệ." }, 400);
    }

    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !(serviceKey || anonKey)) {
      return jsonResponse({ error: "Thiếu cấu hình Supabase trên server." }, 500);
    }

    const supabase = createClient(supabaseUrl, serviceKey || anonKey);

    // Optional receipt upload (requires SUPABASE_SERVICE_ROLE_KEY for secure storage write)
    let receiptUrl = null;
    if (receipt_base64) {
      if (!serviceKey) {
        return jsonResponse(
          { error: "Server chưa cấu hình SUPABASE_SERVICE_ROLE_KEY để tài xế tải ảnh biên lai." },
          500
        );
      }

      const mime = ALLOWED_MIME.has(receipt_type) ? receipt_type : "image/jpeg";
      const cleanBase64 = String(receipt_base64).includes(",")
        ? String(receipt_base64).split(",")[1]
        : String(receipt_base64);
      const buffer = Buffer.from(cleanBase64, "base64");

      if (buffer.byteLength > MAX_BYTES) {
        return jsonResponse({ error: "Ảnh biên lai vượt quá giới hạn 5MB." }, 400);
      }

      const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
      const path = `driver/${driver_id}/${booking_id}-${Date.now()}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from("payment-receipts")
        .upload(path, buffer, { contentType: mime, upsert: false });

      if (uploadErr) {
        return jsonResponse({ error: `Không tải được ảnh biên lai: ${uploadErr.message}` }, 500);
      }

      const { data: pubData } = supabase.storage
        .from("payment-receipts")
        .getPublicUrl(path);
      receiptUrl = pubData?.publicUrl || null;
    }

    const { data, error } = await supabase.rpc("driver_record_payment", {
      p_driver_id: driver_id,
      p_booking_id: booking_id,
      p_amount: numericAmount,
      p_method: method,
      p_note: note ? String(note).trim() : null,
      p_receipt_url: receiptUrl,
      p_paid_at: paid_at || new Date().toISOString(),
    });

    if (error) {
      return jsonResponse({ error: error.message || "Không thể ghi nhận khoản thu." }, 400);
    }

    return jsonResponse(data, 200);
  } catch (err) {
    console.error("driver-payment API error:", err);
    return jsonResponse({ error: err?.message || "Lỗi hệ thống." }, 500);
  }
}
