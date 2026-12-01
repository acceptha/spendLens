import type { SelectHTMLAttributes } from "react";
import { FIELD, type FieldSize } from "./fieldStyles";

type Props = Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> & { size?: FieldSize };

export function Select({ size = "sm", className = "", ...rest }: Props) {
  return <select {...rest} className={`${FIELD[size]} ${className}`.trim()} />;
}
