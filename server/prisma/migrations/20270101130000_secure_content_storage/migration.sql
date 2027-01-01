INSERT INTO storage.buckets (id, name, public)
VALUES ('varient-content', 'varient-content', false)
ON CONFLICT (id) DO UPDATE SET public = false;

CREATE POLICY "varient content owner access"
ON storage.objects
FOR ALL
TO authenticated
USING (
  bucket_id = 'varient-content'
  AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
)
WITH CHECK (
  bucket_id = 'varient-content'
  AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
);
