export default function Modal({ title, children, onClose, footer, size }) {
  const sizeClass = size === 'lg' ? ' modal--lg' : size === 'sm' ? ' modal--sm' : '';
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={`modal${sizeClass}`} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{title}</h3>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}
