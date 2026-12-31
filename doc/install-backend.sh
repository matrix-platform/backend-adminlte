folder='vendor/matrix-platform/backend-adminlte'

cp -R ${folder}/www .

rm -rf www/adminlte www/js/ckeditor
mkdir -p www/adminlte
cp -R vendor/almasaeed2010/adminlte/dist vendor/almasaeed2010/adminlte/plugins www/adminlte
cp -R vendor/ckeditor/ckeditor www/js

# 範例檔不需要登入就能開啟，且有已知漏洞（CVE-2024-24816）
rm -rf www/js/ckeditor/samples

touch www/css/backend-custom.css www/css/ckeditor.css

for path in $(cat ${folder}/doc/gitignore) ; do
    grep -qxF "$path" .gitignore || echo "$path" >> .gitignore
done
