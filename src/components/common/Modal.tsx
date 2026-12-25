import React from 'react';
import { ThreeDButton } from '../3d/ThreeDButton.tsx';
import { ThreeDModal, type ThreeDModalProps } from '../3d/ThreeDModal.tsx';

export const Modal: React.FC<ThreeDModalProps> = (props) => <ThreeDModal {...props} />;

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  loading?: boolean;
  variant?: 'danger' | 'primary';
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirm',
  loading = false,
  variant = 'primary',
}) => {
  return (
    <ThreeDModal
      open={open}
      onClose={onClose}
      title={title}
      maxWidthClass="max-w-md"
      footer={
        <>
          <ThreeDButton variant="outline" onClick={onClose} disabled={loading}>
            Cancel
          </ThreeDButton>
          <ThreeDButton
            variant={variant === 'danger' ? 'danger' : 'primary'}
            onClick={onConfirm}
            loading={loading}
          >
            {loading ? 'Processing...' : confirmLabel}
          </ThreeDButton>
        </>
      }
    >
      <p className="text-sm text-[#4A323A] leading-relaxed">{message}</p>
    </ThreeDModal>
  );
};
