export function ReportDemoLink() {
  return (
    <p className="small" style={{ margin: '12px 0 0' }}>
      <a className="link" href={`${import.meta.env.BASE_URL}report-demo/`}>Try with sample data</a>
    </p>
  );
}
