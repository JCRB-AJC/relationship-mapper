import { z } from "zod";

export const createDonationSchema = z.object({
  amount: z.number().int().min(1, "Amount must be at least 1 cent"),
  donorName: z.string().max(200).optional().nullable(),
  donorEmail: z.string().email().max(300).optional().nullable(),
  peopleId: z.string().uuid().optional().nullable(),
  isAnonymous: z.boolean().optional(),
  paymentMethod: z.enum(["stripe", "zeffy", "cash", "check", "ach", "online", "pledge", "other"]).optional(),
  tributeType: z.enum(["in_honor_of", "in_memory_of"]).optional().nullable(),
  tributeName: z.string().max(200).optional().nullable(),
  isTaxDeductible: z.boolean().optional(),
  taxDeductibleAmount: z.number().int().min(0).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  group: z.string().max(200).optional().nullable(),
  donatedAt: z.string().optional().nullable(),
  sponsorshipLevelId: z.string().uuid().optional().nullable(),
  partnerId: z.string().uuid().optional().nullable(),
  sponsoredSeats: z.number().int().min(0).optional().nullable(),
  seatsUsed: z.number().int().min(0).optional().nullable(),
});

export const updateDonationCalSchema = z.object({
  calWrittenAt: z.string().optional().nullable(),
  calSentAt: z.string().optional().nullable(),
});

export const updateDonationSeatsSchema = z.object({
  seatsUsed: z.number().int().min(0).nullable(),
  sponsoredSeats: z.number().int().min(0).optional().nullable(),
  seatsChangeNote: z.string().max(5000).optional().nullable(),
});

export const updateDonationSeatPlanSchema = z.object({
  assumedSeats: z.number().int().min(0).optional().nullable(),
  seatsReleased: z.number().int().min(0).optional().nullable(),
  attendancePlan: z.enum(["UNKNOWN", "USING_SEATS", "OTHER_TABLE", "NOT_ATTENDING"]).optional(),
});

export const editDonationSchema = z.object({
  amount: z.number().int().min(1, "Amount must be at least 1 cent").optional(),
  donorName: z.string().max(200).optional().nullable(),
  donorEmail: z.string().email().max(300).optional().nullable().or(z.literal("")),
  paymentMethod: z.enum(["stripe", "zeffy", "cash", "check", "ach", "online", "pledge", "other"]).optional(),
  donatedAt: z.string().optional().nullable(),
  isTaxDeductible: z.boolean().optional(),
  taxDeductibleAmount: z.number().int().min(0).optional().nullable(),
  sponsorshipLevelId: z.string().uuid().optional().nullable(),
  tributeType: z.enum(["in_honor_of", "in_memory_of"]).optional().nullable().or(z.literal("")),
  tributeName: z.string().max(200).optional().nullable(),
  isAnonymous: z.boolean().optional(),
  notes: z.string().max(2000).optional().nullable(),
});

export const updateDonationApprovalSchema = z.object({
  approvalStatus: z.enum(["APPROVED", "REJECTED"]),
  peopleId: z.string().uuid().optional().nullable(),
  createPerson: z
    .object({
      firstName: z.string().min(1),
      lastName: z.string().min(1),
      email: z.string().email().optional().nullable(),
    })
    .optional()
    .nullable(),
});

export type CreateDonationInput = z.infer<typeof createDonationSchema>;
export type UpdateDonationApprovalInput = z.infer<typeof updateDonationApprovalSchema>;
