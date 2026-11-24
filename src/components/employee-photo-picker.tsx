"use client";

import Image from "next/image";
import { ImagePlus, UserRound } from "lucide-react";
import { useId, useRef, useState } from "react";
import { menuImageTypes, prepareMenuImage } from "@/lib/menu-image";

export default function EmployeePhotoPicker({
  profilePicture,
  onPictureChange,
  preparingPhoto,
  onPreparingChange,
  disabled = false,
}: {
  profilePicture: string;
  onPictureChange: (value: string) => void;
  preparingPhoto: boolean;
  onPreparingChange: (preparing: boolean) => void;
  disabled?: boolean;
}) {
  const [photoError, setPhotoError] = useState("");
  const photoInput = useRef<HTMLInputElement>(null);
  const helpId = useId();

  async function choosePhoto(file: File) {
    onPreparingChange(true);
    setPhotoError("");
    try {
      onPictureChange(
        await prepareMenuImage(file, [960, 800, 640, 512, 420, 320, 240, 160]),
      );
    } catch (error) {
      setPhotoError(
        error instanceof Error ? error.message : "Could not prepare the photo.",
      );
    } finally {
      onPreparingChange(false);
    }
  }

  return (
    <div className="employee-setup-photo">
      <div className="employee-setup-avatar">
        {profilePicture ? (
          <Image
            src={profilePicture}
            width={64}
            height={64}
            alt="Profile picture preview"
            unoptimized
          />
        ) : (
          <UserRound size={25} aria-hidden="true" />
        )}
      </div>
      <div>
        <p className="employee-setup-photo-label">
          Profile picture <span>Optional</span>
        </p>
        <p className="employee-setup-help" id={helpId}>
          JPG, PNG, or WebP up to 10 MB.
        </p>
        <input
          ref={photoInput}
          type="file"
          accept={menuImageTypes.join(",")}
          aria-label="Profile picture"
          hidden
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void choosePhoto(file);
          }}
        />
        <div className="employee-setup-photo-actions">
          <button
            type="button"
            disabled={disabled || preparingPhoto}
            aria-describedby={helpId}
            onClick={() => photoInput.current?.click()}
          >
            <ImagePlus size={15} aria-hidden="true" />
            {preparingPhoto
              ? "Preparing photo…"
              : profilePicture
                ? "Change photo"
                : "Upload photo"}
          </button>
          {profilePicture && (
            <button
              type="button"
              disabled={disabled || preparingPhoto}
              onClick={() => {
                onPictureChange("");
                setPhotoError("");
              }}
            >
              Remove photo
            </button>
          )}
        </div>
        {photoError && (
          <p className="employee-field-error" role="alert">
            {photoError}
          </p>
        )}
      </div>
    </div>
  );
}
