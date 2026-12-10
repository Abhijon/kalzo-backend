import "dotenv/config";
import { readFileSync } from "fs";
import path from "path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

type ArtFormSeed = { type: string; subtypes: string[] };
type LocationSeed = { name: string; cities: string[] };
type DummyArtistSeed = {
  email: string;
  stageName: string;
  legalName: string;
  discipline: string;
  subcategory: string;
  baseCity: string;
  stateName: string;
  rateInr: number;
  pricingUnit: "hour" | "event" | "plate";
  bio: string;
};

/** Public sample MP4s — used for face video + reels. */
const SAMPLE_VIDEOS = [
  "https://download.samplelib.com/mp4/sample-5s.mp4",
  "https://download.samplelib.com/mp4/sample-10s.mp4",
  "https://download.samplelib.com/mp4/sample-15s.mp4",
  "https://download.samplelib.com/mp4/sample-20s.mp4",
  "https://download.samplelib.com/mp4/sample-30s.mp4",
  "https://www.w3schools.com/html/mov_bbb.mp4",
  "https://www.w3schools.com/html/movie.mp4",
  "https://filesamples.com/samples/video/mp4/sample_640x360.mp4",
] as const;

/** Stable Unsplash cover images. */
const COVER_PHOTOS = [
  "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=1200&h=800&q=80",
  "https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?auto=format&fit=crop&w=1200&h=800&q=80",
  "https://images.unsplash.com/photo-1514320291840-3092126d2066?auto=format&fit=crop&w=1200&h=800&q=80",
  "https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?auto=format&fit=crop&w=1200&h=800&q=80",
  "https://images.unsplash.com/photo-1429962714451-bb934ecdc4ec?auto=format&fit=crop&w=1200&h=800&q=80",
  "https://images.unsplash.com/photo-1470229722913-7c0e2dbbafd3?auto=format&fit=crop&w=1200&h=800&q=80",
  "https://images.unsplash.com/photo-1459749411175-04bf5296774d?auto=format&fit=crop&w=1200&h=800&q=80",
  "https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=1200&h=800&q=80",
  "https://images.unsplash.com/photo-1506157786151-b8491531f063?auto=format&fit=crop&w=1200&h=800&q=80",
  "https://images.unsplash.com/photo-1492684223066-81342ee5ff30?auto=format&fit=crop&w=1200&h=800&q=80",
  "https://images.unsplash.com/photo-1483412033650-1015d444ee19?auto=format&fit=crop&w=1200&h=800&q=80",
  "https://images.unsplash.com/photo-1464375117522-1311d6a5b81f?auto=format&fit=crop&w=1200&h=800&q=80",
] as const;

const PORTRAIT_PHOTOS = [
  "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=800&h=1000&q=80",
  "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=800&h=1000&q=80",
  "https://images.unsplash.com/photo-1529626455594-4ff0802cfb7e?auto=format&fit=crop&w=800&h=1000&q=80",
  "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=800&h=1000&q=80",
  "https://images.unsplash.com/photo-1531746020798-e6953c6e8e04?auto=format&fit=crop&w=800&h=1000&q=80",
  "https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=800&h=1000&q=80",
  "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?auto=format&fit=crop&w=800&h=1000&q=80",
  "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&w=800&h=1000&q=80",
  "https://images.unsplash.com/photo-1517841905240-472988babdf9?auto=format&fit=crop&w=800&h=1000&q=80",
  "https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&w=800&h=1000&q=80",
  "https://images.unsplash.com/photo-1488426862026-3ee34a7d66df?auto=format&fit=crop&w=800&h=1000&q=80",
  "https://images.unsplash.com/photo-1463453091185-61582044d556?auto=format&fit=crop&w=800&h=1000&q=80",
] as const;

async function seedRoles() {
  for (const name of ["CUSTOMER", "ARTIST", "ADMIN"] as const) {
    await prisma.role.upsert({
      where: { name },
      create: { name },
      update: {},
    });
  }
  console.log("Seeded roles CUSTOMER / ARTIST / ADMIN");
}

async function seedArtForms() {
  const file = path.join(__dirname, "art-forms.seed.json");
  const rows = JSON.parse(readFileSync(file, "utf8")) as ArtFormSeed[];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    await prisma.artForm.upsert({
      where: { type: row.type },
      create: { type: row.type, subtypes: row.subtypes, sortOrder: i },
      update: { subtypes: row.subtypes, sortOrder: i },
    });
  }
  console.log(`Seeded ${rows.length} art forms`);
}

async function seedLocations() {
  const file = path.join(__dirname, "locations.seed.json");
  const rows = JSON.parse(readFileSync(file, "utf8")) as LocationSeed[];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const state = await prisma.locationState.upsert({
      where: { name: row.name },
      create: { name: row.name, sortOrder: i },
      update: { sortOrder: i },
    });

    for (const city of row.cities) {
      await prisma.locationCity.upsert({
        where: { stateId_name: { stateId: state.id, name: city } },
        create: { name: city, stateId: state.id },
        update: {},
      });
    }
  }
  console.log(`Seeded ${rows.length} location states`);
}

async function seedDummyArtists() {
  const file = path.join(__dirname, "dummy-artists.seed.json");
  const rows = JSON.parse(readFileSync(file, "utf8")) as DummyArtistSeed[];
  const artistRole = await prisma.role.findUnique({ where: { name: "ARTIST" } });
  if (!artistRole) throw new Error("ARTIST role missing — seed roles first");

  let created = 0;
  let updated = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const photo = PORTRAIT_PHOTOS[i % PORTRAIT_PHOTOS.length]!;
    const artPhoto = COVER_PHOTOS[i % COVER_PHOTOS.length]!;
    const faceVideo = SAMPLE_VIDEOS[i % SAMPLE_VIDEOS.length]!;
    const reelA = SAMPLE_VIDEOS[i % SAMPLE_VIDEOS.length]!;
    const reelB = SAMPLE_VIDEOS[(i + 3) % SAMPLE_VIDEOS.length]!;
    const reelC = SAMPLE_VIDEOS[(i + 5) % SAMPLE_VIDEOS.length]!;
    const mobile = `9${String(100000000 + i).slice(0, 9)}`;
    const travelExcluding = i % 3 === 0;

    const existing = await prisma.user.findUnique({
      where: { email: row.email },
      include: { artistProfile: true },
    });

    const profileData = {
      mobileNumber: mobile,
      stageName: row.stageName,
      legalName: row.legalName,
      baseCity: row.baseCity,
      stateName: row.stateName,
      currentCity: row.baseCity,
      currentState: row.stateName,
      preferredCities: [row.baseCity],
      preferredStates: [row.stateName],
      discipline: row.discipline,
      subcategory: row.subcategory,
      bio: row.bio,
      instagram: `@${row.stageName.toLowerCase().replace(/[^a-z0-9]+/g, "")}`,
      rateInr: row.rateInr,
      pricingUnit: row.pricingUnit,
      travelSetting: travelExcluding ? "excluding" : "including",
      travelChargeInr: travelExcluding ? 1500 + i * 100 : 0,
      stayChargeInr: travelExcluding ? 2000 : 0,
      cityRates: {},
      photoPath: photo,
      artPhotoPath: artPhoto,
      faceVideoPath: faceVideo,
      reels: [reelA, reelB, reelC],
      primaryReel: 0,
      draftStep: 4,
      verificationStatus: "verified" as const,
      rejectionReason: null,
      kycStatus: "success" as const,
      kycVerifiedName: row.legalName,
      kycMaskedAadhaar: "XXXX-XXXX-1234",
      kycDob: "1992-05-15",
      kycGender: i % 2 === 0 ? "F" : "M",
      kycVerifiedAt: new Date(),
      bankAccountHolder: row.legalName,
      bankName: "HDFC Bank",
      bankAccountNumber: `50100${String(100000000 + i)}`,
      bankIfsc: "HDFC0001234",
      avgRating: Number((3.8 + (i % 12) * 0.1).toFixed(1)),
      reviewCount: 2 + (i % 18),
    };

    let profileId: string;

    if (existing?.artistProfile) {
      await prisma.user.update({
        where: { id: existing.id },
        data: { isActive: true, deletedAt: null, roleId: artistRole.id },
      });
      const profile = await prisma.artistProfile.update({
        where: { id: existing.artistProfile.id },
        data: profileData,
      });
      profileId = profile.id;
      updated += 1;
    } else if (existing) {
      await prisma.user.update({
        where: { id: existing.id },
        data: { isActive: true, deletedAt: null, roleId: artistRole.id },
      });
      const profile = await prisma.artistProfile.create({
        data: { userId: existing.id, ...profileData },
      });
      profileId = profile.id;
      created += 1;
    } else {
      const user = await prisma.user.create({
        data: {
          email: row.email,
          roleId: artistRole.id,
          isActive: true,
          artistProfile: { create: profileData },
        },
        include: { artistProfile: true },
      });
      profileId = user.artistProfile!.id;
      created += 1;
    }

    // Thu–Sun open so date filters work in FE testing.
    for (const weekday of [0, 1, 2, 3, 4, 5, 6]) {
      const isActive = weekday === 5 || weekday === 6 || weekday === 0 || weekday === 4;
      await prisma.artistAvailabilityWeekday.upsert({
        where: {
          artistProfileId_weekday: { artistProfileId: profileId, weekday },
        },
        create: { artistProfileId: profileId, weekday, isActive },
        update: { isActive },
      });
    }
  }

  console.log(`Seeded dummy artists: ${created} created, ${updated} updated (${rows.length} total)`);
}

async function main() {
  await seedRoles();
  await seedArtForms();
  await seedLocations();
  await seedDummyArtists();
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (err) => {
    console.error(err);
    await prisma.$disconnect();
    process.exit(1);
  });
