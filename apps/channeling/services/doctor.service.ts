'use server';

import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import {
  CreateDoctorPayload,
  ExportDoctorQuery,
  getDoctorQuery,
  UpdateDoctorPayload
} from '@/types/doctor';
import { z } from 'zod';
import { sriLankaPhoneRegex, sriLankaMobileRegex } from '@/lib/regex';
import { padCode } from '@/lib/utils';
import { getNextSequenceNumber } from '@/services/channel-booking/helpers/sequence';
import { createAccount } from '@/services/accounting/account.service';
import { getAccountBalance } from '@/services/accounting/balance-calc.service';

// ==== PREFIX ==== //
const PREFIX = 'DR';
const MAX_CODE = Number(process.env.MAX_CODE) || 1000;

// ==== DOCTOR: VALIDATION SCHEMA ==== //
const doctorSchema = z.object({
  title: z.string().min(1, 'This field is mandatory'),
  name: z
    .string()
    .min(1, 'This field is mandatory')
    .max(150, 'Must be less than 150 characters'),
  specialityId: z.string().min(1, 'This field is mandatory'),
  order: z.number().min(0, 'Must be 0 or greater'),
  phone: z
    .string()
    .nullable()
    .optional()
    .refine(
      (val) => !val || sriLankaPhoneRegex.test(val),
      'Phone Number Ex: 07x xxxxxxx'
    ),
  mobile: z
    .string()
    .nullable()
    .optional()
    .transform((val) => val?.trim().replace(/\s/g, '') ?? '')
    .refine(
      (val) => !val || sriLankaMobileRegex.test(val),
      'Mobile Number Ex: 07x xxxxxxx'
    ),
  registrationNumber: z.string().trim().optional().nullable(),
  tinNumber: z.string().trim().optional().nullable(),
  nic: z.string().trim().optional().nullable(),
  whtPercentage: z.coerce
    .number()
    .min(0, 'Must be 0 or greater')
    .max(100, 'Must be 100 or less'),
  moveBookingsOnPayment: z.boolean(),
  availableForChanneling: z.boolean().optional(),
  qualification: z.string().trim().optional().nullable(),
  referralCharge: z.number().min(0, 'Must be 0 or greater'),
  sessionNoPrefix: z.string().optional().nullable(),
  fax: z.string().optional().nullable(),
  addressLine1: z.string().optional().nullable(),
  addressLine2: z.string().optional().nullable(),
  city: z.string().optional().nullable(),
  status: z
    .number()
    .int()
    .refine((val) => val === 0 || val === 1, {
      message: 'Visibility must be Unpublish (0) or Publish (1)'
    }),
  locationIds: z.array(z.string()).optional()
});

const doctorUpdateSchema = doctorSchema.partial().extend({
  id: z.string().min(1, 'Doctor ID is required')
});

/** Normalize mobile for storage and uniqueness comparison (trim, remove spaces) */
function normalizeMobile(mobile: string): string {
  return (mobile ?? '').trim().replace(/\s/g, '') || '';
}

/** Check if another doctor already has this mobile (excluding doctorId if provided). Compares normalized values. */
async function isDoctorMobileTaken(mobile: string, excludeDoctorId?: string): Promise<boolean> {
  const normalized = normalizeMobile(mobile);
  if (!normalized) return false;
  const doctors = await prisma.doctor.findMany({
    where: { mobile: { not: null } },
    select: { id: true, mobile: true },
  });
  return doctors.some(
    (d) => d.mobile && normalizeMobile(d.mobile) === normalized && d.id !== excludeDoctorId
  );
}

function normalizeRegistrationNumber(value: string | null | undefined): string {
  return (value ?? '').trim();
}

/** Another doctor already has this registration number. Blank is allowed on many doctors. */
async function isDoctorRegistrationNumberTaken(
  registrationNumber: string,
  excludeDoctorId?: string
): Promise<boolean> {
  const normalized = normalizeRegistrationNumber(registrationNumber);
  if (!normalized) return false;
  const key = normalized.toLowerCase();
  const doctors = await prisma.doctor.findMany({
    where: { registrationNumber: { not: null } },
    select: { id: true, registrationNumber: true },
  });
  return doctors.some(
    (d) =>
      d.id !== excludeDoctorId &&
      normalizeRegistrationNumber(d.registrationNumber).toLowerCase() === key
  );
}

type doctorInput = z.infer<typeof doctorSchema>;

/** The move stays off unless this doctor has a WHT percentage and the switch is explicitly on. */
function moveBookingsOnPaymentForSave(
  whtPercentage: number | null | undefined,
  enabled: boolean | null | undefined
): boolean {
  return (whtPercentage ?? 0) > 0 && enabled === true;
}

// ==== DOCTOR: LAST CODE ==== //
export const lastDoctorCode = async (): Promise<{
  success: boolean;
  message?: string;
  data?: string;
  error?: { message?: string };
}> => {
  try {
    const lastDoctor = await prisma.doctor.findFirst({
      orderBy: { createdAt: 'desc' },
      select: { code: true }
    });

    if (!lastDoctor) {
      return {
        success: false,
        message: 'Code not found'
      };
    }

    return {
      success: true,
      data: lastDoctor.code
    };
  } catch (error: any) {
    return {
      success: false,
      error: {
        message: error.message || 'lastDoctorCode Error'
      }
    };
  }
};

// ==== DOCTOR: CODE GENERATION (Sequence model, same pattern as speciality/appointment) ==== //
const DOCTOR_SCOPE = 'doctor';

export const getNextDoctorCode = async (): Promise<{
  success: boolean;
  message?: string;
  data?: string;
  error?: {
    message?: string;
  };
}> => {
  try {
    const result = await getNextSequenceNumber(DOCTOR_SCOPE, {
      startFrom: 1,
      max: MAX_CODE,
    });

    if (!result.success) {
      return {
        success: false,
        message: 'Maximum Doctor code limit reached',
      };
    }

    return {
      success: true,
      data: `${PREFIX}${padCode(result.value, 4)}`, // FORMAT: DR0001
    };
  } catch (error: any) {
    console.log('getNextDoctorCode error', error);
    return {
      success: false,
      error: {
        message: error.message || 'Getting code error',
      },
    };
  }
};

// ================ //
// CRUD OPERATIONS
// ================ //

// ==== CREATE DOCTOR ==== //
export const createDoctorService = async (
  payload: CreateDoctorPayload,
  user?: { id?: string; name?: string }
): Promise<{
  success: boolean;
  data?: any;
  message?: string;
  error?: {
    message?: string;
    issues?: any;
  };
}> => {
  try {
    const parsed = doctorSchema.safeParse(payload);

    if (!parsed.success) {
      return {
        success: false,
        error: {
          message: 'Validation failed',
          issues: parsed.error.flatten().fieldErrors
        }
      };
    }

    const data = parsed.data;

    const mobileNormalized = normalizeMobile(data.mobile);
    if (await isDoctorMobileTaken(mobileNormalized)) {
      return {
        success: false,
        error: {
          message: 'Mobile number is already in use by another doctor',
          issues: { mobile: ['Mobile number is already in use by another doctor'] },
        },
      };
    }

    if (await isDoctorRegistrationNumberTaken(data.registrationNumber ?? '')) {
      return {
        success: false,
        error: {
          message: 'Registration number is already in use by another doctor',
          issues: {
            registrationNumber: ['Registration number is already in use by another doctor'],
          },
        },
      };
    }

    const doctorCodeResult = await getNextDoctorCode();

    if (!doctorCodeResult.success || !doctorCodeResult.data) {
      return {
        success: false,
        message: doctorCodeResult.message || 'Failed to generate doctor code'
      };
    }

    const userRelation = user?.id ? { connect: { id: user.id } } : undefined;
    const locationIds = (data.locationIds ?? []).filter(Boolean);

    const doctor = await prisma.doctor.create({
      data: {
        title: data.title,
        name: data.name,
        code: doctorCodeResult.data,
        order: data.order,
        phone: data.phone ?? null,
        mobile: mobileNormalized || null,
        fax: data.fax?.trim() || null,
        addressLine1: data.addressLine1 ?? null,
        addressLine2: data.addressLine2 ?? null,
        city: data.city ?? null,
        registrationNumber: data.registrationNumber?.trim() || null,
        tinNumber: data.tinNumber?.trim() || null,
        nic: data.nic?.trim() || null,
        qualification: data.qualification ?? '',
        whtPercentage: data.whtPercentage,
        moveBookingsOnPayment: moveBookingsOnPaymentForSave(
          data.whtPercentage,
          data.moveBookingsOnPayment
        ),
        availableForChanneling: data.availableForChanneling !== false,
        referralCharge: data.referralCharge,
        sessionNoPrefix: data.sessionNoPrefix ?? null,
        status: data.status,

        speciality: {
          connect: { id: data.specialityId }
        },

        createdUser: userRelation,
        updatedUser: userRelation
      }
    });

    if (locationIds.length > 0) {
      await prisma.doctorLocation.createMany({
        data: locationIds.map((locationId) => ({
          doctorId: doctor.id,
          locationId,
        })),
      });
    }

    const accountResult = await createAccount({
      name: `Doctor Payable - ${doctor.name}`,
      type: 'PAYABLE',
      doctorId: doctor.id,
      code: `DOC-${doctor.code}`,
    });
    if (!accountResult.success) {
      const accountError = accountResult.error ?? 'Unknown error';
      return {
        success: true,
        data: doctor,
        message: `Doctor created successfully. The linked GL account could not be created: ${accountError}. Please create it manually from the Accounting section or the doctor edit page.`,
      };
    }

    return {
      success: true,
      data: doctor,
      message: 'Doctor created successfully'
    };
  } catch (error: any) {
    console.error('createDoctorService error:', error);

    if (error.code === 'P2002') {
      return {
        success: false,
        error: {
          message: 'Duplicate record detected',
          issues: error.meta?.target
        }
      };
    }

    return {
      success: false,
      error: {
        message: error.message || 'Failed to create doctor'
      }
    };
  }
};

// ==== UPDATE DOCTOR ==== //
export const updateOneDoctorService = async (
  id: string,
  payload: UpdateDoctorPayload,
  user?: { id?: string }
): Promise<{
  success: boolean;
  data?: any;
  message?: string;
  error?: {
    message?: string;
    issues?: any;
  };
}> => {
  try {
    const { locationIds, ...restPayload } = payload;
    const parsed = doctorUpdateSchema.safeParse({
      ...restPayload,
      id
    });

    if (!parsed.success) {
      return {
        success: false,
        error: {
          message: 'Validation failed',
          issues: parsed.error.flatten().fieldErrors
        }
      };
    }

    const data = parsed.data;

    if (data.mobile !== undefined && data.mobile !== null) {
      const mobileNormalized = normalizeMobile(data.mobile);
      if (await isDoctorMobileTaken(mobileNormalized, id)) {
        return {
          success: false,
          error: {
            message: 'Mobile number is already in use by another doctor',
            issues: { mobile: ['Mobile number is already in use by another doctor'] },
          },
        };
      }
    }

    if (
      data.registrationNumber !== undefined &&
      (await isDoctorRegistrationNumberTaken(data.registrationNumber ?? '', id))
    ) {
      return {
        success: false,
        error: {
          message: 'Registration number is already in use by another doctor',
          issues: {
            registrationNumber: ['Registration number is already in use by another doctor'],
          },
        },
      };
    }

    const userRelation = user?.id ? { connect: { id: user.id } } : undefined;

    let moveBookingsOnPayment = data.moveBookingsOnPayment;
    if (
      data.moveBookingsOnPayment !== undefined ||
      (data.whtPercentage !== undefined && data.whtPercentage <= 0)
    ) {
      let whtPercentage = data.whtPercentage;
      if (whtPercentage === undefined) {
        const existing = await prisma.doctor.findUnique({
          where: { id },
          select: { whtPercentage: true },
        });
        whtPercentage = existing?.whtPercentage ?? 0;
      }
      moveBookingsOnPayment = moveBookingsOnPaymentForSave(
        whtPercentage,
        data.moveBookingsOnPayment
      );
    }

    const mobileValue =
      data.mobile !== undefined
        ? (normalizeMobile(data.mobile) || null)
        : undefined;

    const doctor = await prisma.doctor.update({
      where: { id },
      data: {
        title: data.title,
        name: data.name,
        order: data.order,
        phone: data.phone ?? null,
        ...(mobileValue !== undefined && { mobile: mobileValue }),
        fax: data.fax?.trim() || null,
        addressLine1: data.addressLine1 ?? null,
        addressLine2: data.addressLine2 ?? null,
        city: data.city ?? null,
        registrationNumber: data.registrationNumber?.trim() || null,
        tinNumber: data.tinNumber?.trim() || null,
        nic: data.nic?.trim() || null,
        qualification: data.qualification ?? '',
        ...(data.whtPercentage !== undefined && { whtPercentage: data.whtPercentage }),
        ...(moveBookingsOnPayment !== undefined && {
          moveBookingsOnPayment,
        }),
        ...(data.availableForChanneling !== undefined && {
          availableForChanneling: data.availableForChanneling !== false,
        }),
        referralCharge: data.referralCharge,
        sessionNoPrefix: data.sessionNoPrefix ?? null,
        status: data.status,

        ...(data.specialityId && {
          speciality: {
            connect: { id: data.specialityId }
          }
        }),
        updatedUser: userRelation,
        updatedAt: new Date()
      }
    });

    if (locationIds !== undefined) {
      await prisma.doctorLocation.deleteMany({ where: { doctorId: id } });
      if (locationIds.length > 0) {
        await prisma.doctorLocation.createMany({
          data: locationIds.map((locationId) => ({ doctorId: id, locationId })),
        });
      }
    }

    return {
      success: true,
      data: doctor,
      message: 'Doctor updated successfully'
    };
  } catch (error: any) {
    console.error('updateOneDoctorService error:', error);

    if (error.code === 'P2025') {
      return {
        success: false,
        error: {
          message: 'Doctor not found'
        }
      };
    }

    if (error.code === 'P2002') {
      return {
        success: false,
        error: {
          message: 'Duplicate record detected',
          issues: error.meta?.target
        }
      };
    }

    return {
      success: false,
      error: {
        message: error.message || 'Failed to update doctor'
      }
    };
  }
};

// ==== DELETE DOCTOR ==== //
export const deleteDoctorByIdService = async (
  id: string
): Promise<{
  success: boolean;
  data?: any;
  message?: string;
  error?: {
    message?: string;
  };
}> => {
  try {
    const doctor = await prisma.doctor.delete({
      where: { id }
    });

    return {
      success: true,
      data: doctor,
      message: 'Doctor deleted successfully'
    };
  } catch (error: any) {
    console.error('deleteDoctorByIdService error:', error);

    if (error.code === 'P2025') {
      return {
        success: false,
        error: {
          message: 'Doctor not found'
        }
      };
    }

    return {
      success: false,
      error: {
        message: error.message || 'Failed to delete doctor'
      }
    };
  }
};

// ==== DELETE BULK DOCTORS ==== //
export const bulkDeleteDoctorsByIdsService = async (
  ids: string[]
): Promise<{
  success: boolean;
  data?: {
    count: number;
  };
  message?: string;
  error?: {
    message?: string;
  };
}> => {
  try {
    if (!ids || ids.length === 0) {
      return {
        success: false,
        error: {
          message: 'No doctor IDs provided'
        }
      };
    }

    const result = await prisma.doctor.deleteMany({
      where: {
        id: {
          in: ids
        }
      }
    });

    if (result.count === 0) {
      return {
        success: false,
        error: {
          message: 'No doctors found to delete'
        }
      };
    }

    return {
      success: true,
      data: {
        count: result.count
      },
      message: `${result.count} doctor(s) deleted successfully`
    };
  } catch (error: any) {
    console.error('bulkDeleteDoctorsByIdsService error:', error);

    return {
      success: false,
      error: {
        message: error.message || 'Failed to delete doctors'
      }
    };
  }
};

// ==== GET DOCTORS ==== //
/** Shared list/export where: keyword, speciality, optional branch tags (untagged = all branches). */
function buildDoctorListWhere({
  keyword,
  specialityId,
  locationIds
}: {
  keyword?: string;
  specialityId?: string;
  locationIds?: string[];
}): Prisma.DoctorWhereInput | undefined {
  const and: Prisma.DoctorWhereInput[] = [];

  if (keyword && keyword.trim() !== '') {
    and.push({
      OR: [
        { name: { contains: keyword, mode: Prisma.QueryMode.insensitive } },
        { code: { contains: keyword, mode: Prisma.QueryMode.insensitive } },
        {
          registrationNumber: {
            contains: keyword,
            mode: Prisma.QueryMode.insensitive
          }
        }
      ]
    });
  }

  if (specialityId) {
    and.push({ specialityId });
  }

  if (locationIds && locationIds.length > 0) {
    and.push({
      OR: [
        { doctorLocations: { some: { locationId: { in: locationIds } } } },
        // No branch tags ⇒ available at all branches (same as doctor form)
        { doctorLocations: { none: {} } }
      ]
    });
  }

  if (and.length === 0) return undefined;
  if (and.length === 1) return and[0];
  return { AND: and };
}

export const getAllDoctorsService = async ({
  page,
  limit,
  keyword,
  specialityId,
  locationIds
}: getDoctorQuery): Promise<{
  success: boolean;
  data?: {
    records: any[];
    totalRecords: number;
  };
  message?: string;
  error?: {
    message?: string;
  };
}> => {
  const skip = page * limit;

  const whereClause = buildDoctorListWhere({ keyword, specialityId, locationIds });

  try {
    // Fetch doctors with user relations and linked PAYABLE account
    const records = await prisma.doctor.findMany({
      skip,
      take: limit,
      where: whereClause,
      orderBy: { createdAt: 'desc' },
      include: {
        createdUser: true,
        updatedUser: true,
        accounts: {
          where: { type: 'PAYABLE', isActive: true, NOT: { code: { startsWith: 'DPAY-DOC-' } } },
          take: 1,
        },
      },
    });

    // Fetch specialities for doctors that have valid specialityIds
    const specialityIds = records
      .map(d => d.specialityId)
      .filter((id): id is string => Boolean(id));
    
    const specialitiesMap = new Map();
    if (specialityIds.length > 0) {
      try {
        const specialities = await prisma.speciality.findMany({
          where: {
            id: { in: specialityIds }
          },
          select: {
            id: true,
            name: true,
            code: true
          }
        });
        specialities.forEach(s => specialitiesMap.set(s.id, s));
      } catch (error) {
        console.warn('Error fetching specialities:', error);
      }
    }

    // Map speciality and linked account to each doctor
    const recordsWithSpeciality = records.map(doctor => {
      const acc = doctor.accounts?.[0];
      const { accounts: _acc, ...rest } = doctor;
      return {
        ...rest,
        speciality: doctor.specialityId ? (specialitiesMap.get(doctor.specialityId) || null) : null,
        accountId: acc?.id ?? null,
        accountName: acc?.name ?? null,
        accountCode: acc?.code ?? null,
      };
    });

    const totalRecords = await prisma.doctor.count({
      where: whereClause
    });

    return {
      success: true,
      data: {
        records: recordsWithSpeciality,
        totalRecords
      },
      message: 'Doctors fetched successfully'
    };
  } catch (error: any) {
    console.error('getAllDoctorsService error:', error);

    return {
      success: false,
      error: {
        message: error.message || 'Failed to fetch doctors'
      }
    };
  }
};

// ==== GET ONE DOCTOR ==== //
export const getDoctorByIdService = async (
  id: string
): Promise<{
  success: boolean;
  data?: any;
  message?: string;
  error?: { message?: string };
}> => {
  try {
    if (!id) {
      return {
        success: false,
        error: {
          message: 'Invalid doctor ID'
        }
      };
    }

    // Try to fetch with speciality first
    // Note: in the fallback query we don't include `speciality`, so we keep this as `any`
    // to allow attaching `speciality: null` for downstream code paths.
    let doctor: any;
    try {
      doctor = await prisma.doctor.findUnique({
        where: { id },
        include: {
          createdUser: true,
          updatedUser: true,
          speciality: true,
          accounts: {
            where: { type: 'PAYABLE', isActive: true, NOT: { code: { startsWith: 'DPAY-DOC-' } } },
            take: 1,
          },
        },
      });
    } catch (relationError: any) {
      // If speciality relation fails (e.g., invalid specialityId), fetch without it
      const msg = relationError?.message ?? '';
      if (
        msg.includes('Inconsistent query result') ||
        /field ['`]speciality['`]/i.test(msg) ||
        msg.toLowerCase().includes('invalid speciality')
      ) {
        console.warn(`Doctor ${id} has invalid speciality relation, fetching without it`);
        doctor = await prisma.doctor.findUnique({
          where: { id },
          include: {
            createdUser: true,
            updatedUser: true,
            accounts: {
              where: { type: 'PAYABLE', isActive: true, NOT: { code: { startsWith: 'DPAY-DOC-' } } },
              take: 1,
            },
          },
        });
        // Manually set speciality to null if it wasn't included
        if (doctor) {
          doctor.speciality = null;
        }
      } else {
        throw relationError;
      }
    }

    if (!doctor) {
      return {
        success: false,
        error: { message: 'Doctor not found' }
      };
    }

    let doctorLocations: { locationId: string; location?: { id: string; name: string } | null }[] = [];
    try {
      doctorLocations = await prisma.doctorLocation.findMany({
        where: { doctorId: id },
        select: { locationId: true, location: { select: { id: true, name: true } } },
      });
    } catch (linkError: unknown) {
      console.warn('getDoctorByIdService: doctorLocation lookup failed', linkError);
    }

    const acc = doctor.accounts?.[0];
    const balanceCents = acc ? await getAccountBalance(acc.id) : 0;
    const { accounts: _acc, ...rest } = doctor;
    const locationIds = doctorLocations
      .map((dl) => dl.locationId)
      .filter(Boolean);
    const data = {
      ...rest,
      doctorLocations,
      locationIds,
      balance: balanceCents / 100,
      accountId: acc?.id ?? null,
      accountName: acc?.name ?? null,
      accountCode: acc?.code ?? null,
    };

    return {
      success: true,
      data,
      message: 'Doctor fetched successfully'
    };
  } catch (error: any) {
    console.error('getDoctorByIdService error:', error);

    return {
      success: false,
      error: {
        message: error.message || 'Failed to get doctor'
      }
    };
  }
};

// ==== GET SPECIALITY LIST ==== //
export const getAllSpecialityOptionsService = async () => {
  try {
    const records = await prisma.speciality.findMany({
      where: { status: 1 }
    });

    const totalRecords = await prisma.speciality.count({
      where: { status: 1 }
    });

    return {
      data: records,
      totalRecords
    };
  } catch (error: any) {
    console.log('getAllSpecialityOptionsService error', error);
    throw error;
  }
};

// ==== CHECK SINGLE DOCTOR HAS ACTIVE SESSIONS OR APPROVED LEAVES ==== //
export const checkDoctorHasActiveSessionsOrLeavesService = async (
  doctorId: string
): Promise<{
  success: boolean;
  data?: {
    hasActiveSessions: boolean;
    hasApprovedLeaves: boolean;
  };
  error?: { message?: string };
}> => {
  try {
    if (!doctorId) {
      return {
        success: false,
        error: {
          message: 'Invalid doctor ID'
        }
      };
    }

    // Check for active doctor sessions associated with this doctor
    // DoctorSession: status === 1 means published/active
    const activeSessionsCount = await prisma.doctorSession.count({
      where: {
        doctorId: doctorId,
        status: 1 // 1 = published/active, 0 = unpublished
      }
    });

    // Check for leave records still in effect (not cancelled) for this doctor
    // DoctorLeave: status === 0 = leave active (on leave); status === 1 = leave cancelled
    const approvedLeavesCount = await prisma.doctorLeave.count({
      where: {
        doctorId: doctorId,
        status: 0
      }
    });

    return {
      success: true,
      data: {
        hasActiveSessions: activeSessionsCount > 0,
        hasApprovedLeaves: approvedLeavesCount > 0
      }
    };
  } catch (error: any) {
    console.error('checkDoctorHasActiveSessionsOrLeavesService error', error);
    return {
      success: false,
      error: {
        message: error.message || 'Failed to check doctor sessions and leaves'
      }
    };
  }
};

// ==== CHECK DOCTORS HAVE ACTIVE SESSIONS OR APPROVED LEAVES ==== //
export const checkDoctorsHaveActiveSessionsOrLeavesService = async (
  doctorIds: string[]
): Promise<{
  success: boolean;
  data?: {
    hasActiveSessions: boolean;
    hasApprovedLeaves: boolean;
  };
  error?: { message?: string };
}> => {
  try {
    if (!doctorIds || doctorIds.length === 0) {
      return {
        success: false,
        error: {
          message: 'Invalid doctor IDs'
        }
      };
    }

    // Check for active doctor sessions associated with any of these doctors
    // DoctorSession: status === 1 means published/active
    const activeSessionsCount = await prisma.doctorSession.count({
      where: {
        doctorId: {
          in: doctorIds
        },
        status: 1 // 1 = published/active, 0 = unpublished
      }
    });

    // Check for leave records still in effect (not cancelled) for any of these doctors
    // DoctorLeave: status === 0 = leave active (on leave); status === 1 = leave cancelled
    const approvedLeavesCount = await prisma.doctorLeave.count({
      where: {
        doctorId: {
          in: doctorIds
        },
        status: 0
      }
    });

    return {
      success: true,
      data: {
        hasActiveSessions: activeSessionsCount > 0,
        hasApprovedLeaves: approvedLeavesCount > 0
      }
    };
  } catch (error: any) {
    console.error('checkDoctorsHaveActiveSessionsOrLeavesService error', error);
    return {
      success: false,
      error: {
        message: error.message || 'Failed to check doctor sessions and leaves'
      }
    };
  }
};

// ==== DOCTOR LIST DOWLOAD ==== //
export const getAllDoctorsDownloadService = async ({
  keyword,
  specialityId,
  locationIds
}: ExportDoctorQuery) => {
  try {
    const whereClause = buildDoctorListWhere({ keyword, specialityId, locationIds });

    // Fetch doctors without speciality relation to avoid errors with invalid specialityIds
    const doctors = await prisma.doctor.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
      include: {
        createdUser: true,
        updatedUser: true
      }
    });

    // Fetch specialities separately and map them to doctors
    const specialityIds = [...new Set(doctors.map(d => d.specialityId).filter(Boolean))] as string[];
    const specialities = await prisma.speciality.findMany({
      where: { id: { in: specialityIds } },
      select: { id: true, name: true, code: true, description: true, status: true }
    });
    const specialityMap = new Map(specialities.map(s => [s.id, s]));

    // Enrich doctors with speciality data
    const enrichedDoctors = doctors.map(doctor => ({
      ...doctor,
      speciality: (doctor.specialityId != null ? specialityMap.get(doctor.specialityId) : undefined) ?? null
    }));

    const totalRecords = await prisma.doctor.count({
      where: whereClause
    });

    return {
      doctors: enrichedDoctors,
      totalRecords
    };
  } catch (error: any) {
    console.error('getAllDoctorsDownloadService error', error);
    throw new Error(error.message ?? 'Error getting doctors');
  }
};
