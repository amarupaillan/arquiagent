import { Camera as CameraAccess, CameraView, type PermissionResponse } from "expo-camera";
import { randomUUID } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import * as Haptics from "expo-haptics";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { useKeepAwake } from "expo-keep-awake";
import * as Network from "expo-network";
import { DeviceMotion } from "expo-sensors";
import * as Speech from "expo-speech";
import jpeg from "jpeg-js";
import { createElement, useImperativeHandle, useRef, useState } from "react";
import { Linking, Platform as Phone, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { withoutMetadata } from "../logic/jpeg.ts";
import { readSample } from "../logic/motion.ts";
import { holding, letGo, pictureSizeFor } from "../logic/native.ts";
import { toGrey } from "../logic/quality.ts";
import { COPY, ROOM } from "../logic/room.ts";
import type { CameraProps, Files, Permission, Platform, Shot } from "./types.ts";

/** Longest side of a photo that is kept, and of the copy that is judged. */
const PHOTO_SIDE = 1_600;
const COPY_SIDE = 320;
const JPEG_QUALITY = 0.85;
/** A camera that does not answer in this time was taken by somebody else. */
const SHOT_TIMEOUT = 10_000;
const MOTION_EVERY = 50;

const root = () => new Directory(Paths.document, "rooms");
const folder = (room: string) => new Directory(root(), room);

/**
 * To another name first, and then in its place: a file is never seen half written. `overwrite` takes
 * the old one away before moving the new one, so closing the app right there leaves only the copy:
 * `Rooms.load` puts it back.
 */
async function writeWhole(directory: Directory, name: string, content: string | Uint8Array) {
  if (!directory.exists) directory.create({ intermediates: true });
  const temporary = new File(directory, `${name}.tmp`);
  await temporary.write(content);
  await temporary.move(new File(directory, name), { overwrite: true });
}

const namesIn = (directory: Directory): string[] =>
  directory.exists
    ? directory
        .list()
        .map(({ uri }) => decodeURIComponent(uri.replace(/\/$/, "").split("/").at(-1) ?? ""))
    : [];

const files: Files = {
  rooms: async () => namesIn(root()),
  names: async (room) => namesIn(folder(room)),
  readText: (room, copy = false) => new File(folder(room), copy ? COPY : ROOM).text(),
  restore: (room) => new File(folder(room), COPY).move(new File(folder(room), ROOM)),
  writeText: (room, text) => writeWhole(folder(room), ROOM, text),
  read: (room, file) => new File(folder(room), file).bytes(),
  write: (room, file, bytes) => writeWhole(folder(room), file, bytes),
  remove: async (room, file) => {
    const one = new File(folder(room), file);
    if (one.exists) one.delete();
  },
  uri: (room, file) => new File(folder(room), file).uri,
  free: () => Paths.availableDiskSpace,
};

const SETTINGS = "settings.json";
const settings: Platform["settings"] = {
  async read() {
    const file = new File(Paths.document, SETTINGS);
    return file.exists ? (JSON.parse(await file.text()) as Record<string, unknown>) : {};
  },
  write: (all) => writeWhole(Paths.document, SETTINGS, JSON.stringify(all)),
};

/** The same proportions, with the longest side at most `side`. */
const within = (width: number, height: number, side: number) =>
  width >= height ? { width: Math.min(side, width) } : { height: Math.min(side, height) };

const drop = (uri: string) => {
  const file = new File(uri);
  if (file.exists) file.delete();
};
/** What a temporary file has. It does not stay, also when it cannot be read. */
async function take(uri: string): Promise<Uint8Array> {
  try {
    return await new File(uri).bytes();
  } finally {
    drop(uri);
  }
}
function greyOf(bytes: Uint8Array) {
  const { data, width, height } = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true });
  return toGrey(data, width, height);
}

function Camera({ ref, width, height, onCut }: CameraProps) {
  const view = useRef<CameraView>(null);
  const ready = useRef(false);
  const asked = useRef(false);
  const [pictureSize, setPictureSize] = useState<string>();
  /**
   * Android turns the whole picture in memory and, if it does not fit, gives it lying down without
   * saying so. It is asked for a smaller one, which starts the camera again: it says so when ready.
   */
  const settleSize = async (camera: CameraView) => {
    const sizes = await camera.getAvailablePictureSizesAsync().catch(() => []);
    const size = pictureSizeFor(sizes, PHOTO_SIDE);
    if (size) setPictureSize(size);
    else ready.current = true;
  };
  useImperativeHandle(ref, () => ({
    async shoot(): Promise<Shot> {
      const camera = view.current;
      if (!camera || !ready.current) throw new Error("the camera is not ready");
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("the camera does not answer")), SHOT_TIMEOUT);
      });
      // Without EXIF: the app does not ask for the location either.
      const taken = await Promise.race([
        camera.takePictureAsync({ quality: 1, exif: false, shutterSound: false }),
        late,
      ]).finally(() => clearTimeout(timer));
      try {
        // Loading it applies the orientation to the pixels: from here on it is upright.
        const image = await holding((hold) => {
          const context = hold(ImageManipulator.manipulate(taken.uri));
          context.resize(within(taken.width, taken.height, PHOTO_SIDE));
          return context.renderAsync();
        });
        try {
          const copy = await holding(async (hold) => {
            const context = hold(ImageManipulator.manipulate(image));
            context.resize(within(image.width, image.height, COPY_SIDE));
            return hold(await context.renderAsync()).saveAsync({
              format: SaveFormat.JPEG,
              compress: 0.95,
            });
          });
          return {
            grey: greyOf(await take(copy.uri)),
            async jpeg() {
              const saved = await image.saveAsync({
                format: SaveFormat.JPEG,
                compress: JPEG_QUALITY,
              });
              return withoutMetadata(await take(saved.uri));
            },
            drop: () => letGo(image),
          };
        } catch (error) {
          letGo(image);
          throw error;
        }
      } finally {
        drop(taken.uri);
      }
    },
  }));
  return createElement(CameraView, {
    ref: view,
    style: { width, height },
    facing: "back",
    animateShutter: false,
    // Which way is up comes from how the phone is held, not from the screen, which never turns. On
    // Android expo-camera always does it; on iOS it has to be asked for.
    responsiveOrientationWhenOrientationLocked: true,
    ...(pictureSize !== undefined && { pictureSize }),
    onCameraReady: () => {
      if (Phone.OS !== "android" || asked.current || !view.current) ready.current = true;
      else {
        asked.current = true;
        void settleSize(view.current);
      }
    },
    onMountError: onCut,
  });
}

const permissionOf = ({ granted, canAskAgain }: PermissionResponse): Permission =>
  granted ? "granted" : canAskAgain ? "ask" : "denied";

export const platform: Platform = {
  files,
  settings,
  Camera,
  speaker: {
    speak: (text) => Speech.speak(text, { language: "es-CL" }),
    stop: () => void Speech.stop(),
  },
  permission: async () => permissionOf(await CameraAccess.getCameraPermissionsAsync()),
  askPermission: async () => permissionOf(await CameraAccess.requestCameraPermissionsAsync()),
  openSettings: () => void Linking.openSettings(),
  watchMotion(heard) {
    let stopped = false;
    let stop = () => {};
    void DeviceMotion.isAvailableAsync().then((available) => {
      if (stopped) return;
      if (!available) return heard(null);
      DeviceMotion.setUpdateInterval(MOTION_EVERY);
      const listener = DeviceMotion.addListener((event) => {
        const sample = readSample(Phone.OS, event, performance.now() / 1_000);
        if (sample) heard(sample);
      });
      stop = () => listener.remove();
    });
    return () => {
      stopped = true;
      stop();
    };
  },
  buzz: () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}),
  watchSignal(heard) {
    const tell = ({ isConnected, isInternetReachable }: Network.NetworkState) =>
      heard(isConnected !== false && isInternetReachable !== false);
    void Network.getNetworkStateAsync().then(tell);
    const listener = Network.addNetworkStateListener(tell);
    return () => listener.remove();
  },
  newId: () => randomUUID(),
  useAwake: () => useKeepAwake(),
  useInsets: useSafeAreaInsets,
  useLetterScale: () => useWindowDimensions().fontScale,
  letterZoom: 1,
};
