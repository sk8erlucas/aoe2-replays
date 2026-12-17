-- AlterTable
ALTER TABLE "matches" ADD COLUMN     "instance_id" UUID NOT NULL DEFAULT gen_random_uuid();
