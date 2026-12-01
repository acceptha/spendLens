import type { InputHTMLAttributes } from "react";
import { FIELD, type FieldSize } from "./fieldStyles";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "size"> & { size?: FieldSize };

export function TextField({ size = "sm", className = "", ...rest }: Props) {
  return <input {...rest} className={`${FIELD[size]} ${className}`.trim()} />;
}
