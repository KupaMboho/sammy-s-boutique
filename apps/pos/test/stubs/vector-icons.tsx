/* eslint-disable @typescript-eslint/no-explicit-any */
import { createElement } from "react";

/** Icons are decoration here; the tests assert on text and handlers. */
export const Ionicons = (props: any) => createElement("Icon", { name: props.name });
